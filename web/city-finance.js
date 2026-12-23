// The budget of the transit project: its calendar, its money and every sale, purchase and loan. Pure UMD module.
// A game is a list. `entries` holds each movement of money with its day, `months` what each whole month brought
// (fares, the city's transfer, running costs, loan payments) and how many residents and jobs the lines reached.
// Balance and totals are sums of the two, so a saved game can be checked and replayed.
//   - Money that flows by itself moves once a month, on the month's last day, however fast the calendar runs.
//   - Amounts are whole euros. The balance may go below zero: running costs, loan payments and a plan's streets are
//     still owed. Nothing new can be built until it is positive again.
//   - With infinite money the calendar runs but no money moves.
// Prices and rules come from game-params.js.
(function initCityFinance(root, factory) {
    const api = factory(typeof require === 'function' ? require('./game-params.js') : root.__gameParams);
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__cityFinance = api;
})(typeof window !== 'undefined' ? window : globalThis, function cityFinanceFactory(PARAMS) {
    'use strict';

    const DAYS_PER_YEAR = 365;
    const DAYS_PER_MONTH = DAYS_PER_YEAR / 12;
    const EXPROPRIATION_DAYS = 365;

    // Annual operating & maintenance costs for newly built infrastructure/vehicles only.
    const ANNUAL_OPERATING_COSTS = Object.freeze({
        vehiclePerYear: Object.freeze({ g1000: 280_000, g1435: 480_000, monorail: 320_000 }),
        trackKmPerYear: Object.freeze({ g1000: 120_000, g1435: 200_000, monorail: 150_000 }),
        stationPerYear: Object.freeze({ g1000: 60_000, g1435: 120_000, monorail: 60_000 }),
        depotPerYear: Object.freeze({ g1000: 250_000, g1435: 400_000, monorail: 250_000 }),
    });

    // What one new train costs, by the capacity the planner gives it (200, 400 and
    // 250 places). Trams: ZET's December 2026 order, 20 for EUR 69.8M. Railway: a
    // round figure above the EUR 5.3M paid per electric unit in 2020. Monorail: an
    // assumption between the two.
    const VEHICLE_PRICE_EUR = Object.freeze({ g1000: 3_500_000, g1435: 6_000_000, monorail: 4_500_000 });

    function normalizeGaugeKey(gauge) {
        if (gauge === 'g1435' || gauge === 'monorail' || gauge === 'g1000') return gauge;
        return 'g1000';
    }

    function computeAnnualOperatingCostEur({ tracks = [], stations = [], lines = [] } = {}) {
        let annualEur = 0;
        const trackGaugeById = new Map();
        for (const track of tracks || []) {
            const gauge = normalizeGaugeKey(track?.gauge);
            if (track?.id != null) trackGaugeById.set(track.id, gauge);
            const km = Math.max(0, Number(track?.lengthKm) || 0);
            annualEur += km * ANNUAL_OPERATING_COSTS.trackKmPerYear[gauge];
        }
        for (const st of stations || []) {
            const gauge = normalizeGaugeKey(st?.gauge || trackGaugeById.get(st?.trackId));
            const isDepot = st?.stationType === 'depot';
            annualEur += isDepot
                ? ANNUAL_OPERATING_COSTS.depotPerYear[gauge]
                : ANNUAL_OPERATING_COSTS.stationPerYear[gauge];
        }
        for (const line of lines || []) {
            const gauge = normalizeGaugeKey(line?.gauge);
            const vehicles = Number.isFinite(Number(line?.vehicleCount))
                ? Math.max(0, Number(line.vehicleCount))
                : Array.isArray(line?.trains)
                    ? line.trains.length
                    : 0;
            annualEur += vehicles * ANNUAL_OPERATING_COSTS.vehiclePerYear[gauge];
        }
        return Math.round(annualEur);
    }

    // Days are kept to a thousandth, rounded down so nothing happens later than now; a month's own last day counts
    // as the month after it.
    const monthOf = day => Math.floor(day / DAYS_PER_MONTH + 1e-4);
    const keptDay = day => Math.floor(day * 1000 + 1e-6) / 1000;

    // The monthly payment that clears a loan in `months`, interest included.
    function monthlyPayment(principalEur, annualRate, months) {
        const rate = annualRate / 12;
        return Math.ceil(rate > 0 ? principalEur * rate / (1 - (1 + rate) ** -months) : principalEur / months);
    }

    // The total each kind of entry counts towards, and its sign there.
    const ENTRY_TOTALS = Object.freeze({
        parcel: ['landSalesEur', 1], plot: ['landSalesEur', 1], charge: ['planChargesEur', 1], loan: ['borrowedEur', 1],
        works: ['planWorksEur', -1], purchase: ['planPurchasesEur', -1], expropriation: ['expropriationSpendEur', -1],
        repay: ['debtServicePaidEur', -1], build: ['buildSpendEur', -1],
        // Whole sums out of budgets saved before the list was kept.
        fares: ['simEarningsEur', 1], transfer: ['cityTransfersEur', 1], running: ['operatingCostsEur', -1],
    });
    const MONTH_TOTALS = Object.freeze([['simEarningsEur', 1], ['cityTransfersEur', 1], ['operatingCostsEur', -1], ['debtServicePaidEur', -1]]);
    const MONTH_FIELDS = 7; // four sums of money, then residents, jobs and riders a day
    const MAX_ENTRIES = 5000;
    const MAX_MONTHS = 2400;

    const finite = (value, fallback = 0) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
    const positive = (value, fallback = 0) => Math.max(0, finite(value, fallback));
    const whole = value => Math.round(finite(value));
    const list = (value, max) => (Array.isArray(value) ? value.filter(item => item && typeof item === 'object').slice(0, max) : []);
    const label = value => (typeof value === 'string' ? value.slice(0, 80) : null);

    function isAreaGeometry(geometry) {
        const polygons = geometry?.type === 'Polygon' ? [geometry.coordinates]
            : geometry?.type === 'MultiPolygon' ? geometry.coordinates : null;
        return Array.isArray(polygons) && polygons.length > 0 && polygons.every(rings => (
            Array.isArray(rings) && rings.length > 0 && rings.every(ring => (
                Array.isArray(ring) && ring.length > 3
                && ring.every(point => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]))
            ))
        ));
    }

    // A saved game is public content anyone can submit: known fields only, each as the type it should be.
    function readEntry(raw, lastDay) {
        const entry = { day: Math.min(lastDay, positive(raw.day)), type: raw.type, eur: whole(raw.eur) };
        if (raw.type === 'param') {
            return PARAMS.has(raw.key) && Number.isFinite(raw.value) && Number.isFinite(raw.from)
                ? { ...entry, eur: 0, key: raw.key, from: PARAMS.clamp(raw.key, raw.from), value: PARAMS.clamp(raw.key, raw.value) } : null;
        }
        if (!Object.hasOwn(ENTRY_TOTALS, raw.type)) return null;
        // Undone building returns money; everything else moves it one way.
        if (raw.type !== 'build' && entry.eur * ENTRY_TOTALS[raw.type][1] < 0) return null;
        if (raw.type === 'parcel' || raw.type === 'expropriation') {
            if (!Number.isFinite(raw.parcelId)) return null;
            Object.assign(entry, { parcelId: raw.parcelId, parcelNumber: label(raw.parcelNumber), district: label(raw.district),
                areaM2: positive(raw.areaM2), geometry: isAreaGeometry(raw.geometry) ? raw.geometry : null });
        }
        if (['plot', 'charge', 'works', 'purchase'].includes(raw.type)) {
            if (typeof raw.plan !== 'string' || raw.plan.length > 80) return null;
            entry.plan = raw.plan;
            if (raw.type !== 'plot') entry.keys = (Array.isArray(raw.keys) ? raw.keys : []).filter(key => typeof key === 'string').slice(0, MAX_ENTRIES).map(key => key.slice(0, 100));
        }
        if (raw.type === 'plot') {
            if (typeof raw.key !== 'string') return null;
            Object.assign(entry, { key: raw.key.slice(0, 100), areaM2: positive(raw.areaM2) });
        }
        return entry;
    }

    function emptyState({ simulationActive = false, infiniteMoney = true, params = {} } = {}) {
        return { version: 3, simulationActive: Boolean(simulationActive), infiniteMoney: infiniteMoney !== false, day: 0,
            openingEur: PARAMS.valueOf(params, 'openingEur'), params, entries: [], months: [], loans: [] };
    }

    // Budgets saved by planner 1.9.0 and before kept totals: each becomes one entry, on the day it is known for.
    function fromTotals(raw) {
        const day = positive(raw.simDaysElapsed);
        const parcel = (type, sign, dayField, priceField) => item => ({ ...item, type, day: item[dayField], eur: sign * positive(item[priceField]) });
        const sold = list(raw.soldParcels, MAX_ENTRIES).map(parcel('parcel', 1, 'soldAtDay', 'marketValueEur'));
        const taken = list(raw.expropriations, MAX_ENTRIES).map(parcel('expropriation', -1, 'startedDay', 'costEur'));
        const loans = list(raw.loans, MAX_ENTRIES);
        const opening = 20_000_000;
        const sums = { fares: positive(raw.simEarningsEur), transfer: positive(raw.cityTransfersEur, opening) - opening, running: -positive(raw.operatingCostsEur),
            repay: -positive(raw.debtServicePaidEur), build: -positive(raw.buildSpendEur) };
        const sumOf = items => items.reduce((total, item) => total + whole(item.eur), 0);
        const known = opening + sumOf(sold) + sumOf(taken) + sumOf(Object.values(sums).map(eur => ({ eur })));
        sums.loan = positive(raw.borrowedEur, loans.length || raw.debtServicePaidEur > 0 ? positive(finite(raw.cashEur, known) - known) : 0);
        return { infiniteMoney: raw.infiniteMoney, simulationActive: raw.simulationActive, day, openingEur: opening,
            entries: [...sold, ...taken, ...Object.entries(sums).filter(([, eur]) => whole(eur)).map(([type, eur]) => ({ type, day, eur }))].sort((a, b) => a.day - b.day),
            months: Array.from({ length: Math.min(MAX_MONTHS, monthOf(day)) }, () => Array(MONTH_FIELDS).fill(0)),
            loans: loans.map(loan => ({ remainingEur: loan.remainingEur, rate: loan.interestRate, monthlyEur: positive(loan.annualPaymentEur) / 12 })) };
    }

    function readState(saved, fallbackActive = false) {
        if (!saved || typeof saved !== 'object') return emptyState({ simulationActive: fallbackActive });
        const raw = saved.version === 3 ? saved : fromTotals(saved);
        const state = emptyState({ simulationActive: raw.simulationActive ?? fallbackActive, infiniteMoney: raw.infiniteMoney, params: PARAMS.changed(raw.params) });
        state.openingEur = PARAMS.clamp('openingEur', finite(raw.openingEur, state.openingEur));
        state.months = (Array.isArray(raw.months) ? raw.months : []).slice(0, MAX_MONTHS)
            .map(month => Array.from({ length: MONTH_FIELDS }, (_, index) => positive(whole(Array.isArray(month) ? month[index] : 0))));
        // The months say how much of the calendar has been counted; the day lies in the one after them.
        const start = state.months.length * DAYS_PER_MONTH;
        state.day = Math.min(start + DAYS_PER_MONTH - 0.01, Math.max(start, positive(raw.day)));
        state.entries = list(raw.entries, MAX_ENTRIES).map(entry => readEntry(entry, state.day)).filter(Boolean).sort((a, b) => a.day - b.day);
        state.loans = list(raw.loans, 100).map(loan => ({ remainingEur: positive(whole(loan.remainingEur)),
            rate: Math.min(1, positive(loan.rate)), monthlyEur: Math.max(1, positive(whole(loan.monthlyEur))) })).filter(loan => loan.remainingEur > 0);
        return state;
    }

    // What the budget has paid for each object on the map (route, station, transfer,
    // the trains of a line). An object
    // keeps the part of its price that was free (built with infinite money, or
    // already there when the project was opened), so whatever changes its price
    // later (a tunnel, an undo, a removal) moves only money the budget really paid.
    // `day` is when it was first there. `today` gives the budget's day and `priceOf` an object's price in the game.
    function createBuildLedger({ today = () => 0, priceOf: price = object => object.cost } = {}) {
        const entries = new WeakMap();
        const priceOf = object => Math.max(0, Math.round(Number(price(object)) || 0));
        const entryOf = object => {
            if (!entries.has(object)) entries.set(object, { freeEur: 0, paidEur: 0, day: today() });
            return entries.get(object);
        };

        // The total paid for these objects; objects no longer listed drop out of it.
        function settle(objects, { charge }) {
            let totalEur = 0;
            for (const object of objects) {
                const entry = entryOf(object);
                const price = priceOf(object);
                if (charge) {
                    entry.paidEur = Math.max(0, price - entry.freeEur);
                } else {
                    entry.paidEur = Math.min(entry.paidEur, price);
                    entry.freeEur = price - entry.paidEur;
                }
                totalEur += entry.paidEur;
            }
            return totalEur;
        }

        // Another price for the same object changes nothing that was already paid.
        function setPaid(object, paidEur = entryOf(object).paidEur) {
            const entry = entryOf(object);
            entry.paidEur = Math.max(0, Number(paidEur) || 0);
            entry.freeEur = priceOf(object) - entry.paidEur;
        }

        // A route split in two passes its free part on by length.
        function split(object, parts) {
            const { freeEur } = entryOf(object);
            const total = parts.reduce((sum, part) => sum + (Number(part.lengthKm) || 0), 0);
            for (const part of parts) {
                entryOf(part).day = entryOf(object).day;
                entryOf(part).freeEur = total > 0 ? freeEur * (Number(part.lengthKm) || 0) / total : freeEur / parts.length;
            }
        }

        // An object taken off the map and made again as a new one is still the same purchase.
        function carry(from, to) {
            entries.set(to, { ...entryOf(from) });
        }

        return { settle, setPaid, split, carry, paidFor: object => entryOf(object).paidEur, dayOf: object => entryOf(object).day,
            setDay(object, day) { entryOf(object).day = positive(day); } };
    }

    function createController(saved = null, { onChange = null } = {}) {
        let state, totals, view;

        function use(next) {
            state = next;
            totals = { simEarningsEur: 0, cityTransfersEur: state.openingEur, operatingCostsEur: 0, debtServicePaidEur: 0, landSalesEur: 0, planChargesEur: 0,
                planWorksEur: 0, planPurchasesEur: 0, borrowedEur: 0, expropriationSpendEur: 0, buildSpendEur: 0, cashEur: state.openingEur };
            for (const entry of state.entries) count(ENTRY_TOTALS[entry.type], entry.eur);
            for (const month of state.months) MONTH_TOTALS.forEach((total, index) => count(total, total[1] * month[index]));
            view = null;
        }
        use(readState(saved));

        // Money moves here and nowhere else.
        function count(total, eur) {
            if (!total) return;
            totals[total[0]] += total[1] * eur;
            totals.cashEur += eur;
        }

        function add(entry) {
            const added = { day: Math.min(state.day, keptDay(state.day)), eur: 0, ...entry };
            state.entries.push(added);
            count(ENTRY_TOTALS[added.type], added.eur);
            view = null;
            return added;
        }

        // Many small movements of one kind in a month are one entry.
        function merge(type, eur, rest = {}, keys = null) {
            const month = monthOf(state.day);
            const same = state.entries.findLast(entry => entry.type === type && entry.plan === rest.plan);
            if (!same || monthOf(same.day) !== month) return add({ type, eur, ...rest, ...(keys && { keys }) });
            same.eur += eur;
            count(ENTRY_TOTALS[type], eur);
            if (keys) same.keys.push(...keys);
            else if (!same.eur) state.entries.splice(state.entries.indexOf(same), 1);
            view = null;
            return same;
        }

        function emit(reason = 'mutation') {
            if (typeof onChange === 'function') onChange(getState(), reason);
        }

        const param = key => PARAMS.valueOf(state.params, key);
        const isBudgetConstrained = () => Boolean(state.simulationActive && !state.infiniteMoney);
        const totalDebtEur = () => state.loans.reduce((sum, loan) => sum + loan.remainingEur, 0);
        const started = () => state.entries.length > 0 || state.months.length > 0;

        // The entries by kind, as the map and the panel list them; made again only when the list changed.
        function lists() {
            if (view) return view;
            const of = type => state.entries.filter(entry => entry.type === type);
            const plans = new Map();
            for (const entry of state.entries) {
                const field = { charge: 'paidEur', works: 'worksEur', purchase: 'purchaseEur' }[entry.type];
                if (!field) continue;
                if (!plans.has(entry.plan)) plans.set(entry.plan, { planCid: entry.plan, paidEur: 0, worksEur: 0, purchaseEur: 0, settled: { charge: new Set(), works: new Set(), purchase: new Set() } });
                const plan = plans.get(entry.plan);
                plan[field] += Math.abs(entry.eur);
                for (const key of entry.keys) plan.settled[entry.type].add(key);
            }
            view = {
                soldParcels: of('parcel').map(entry => ({ ...entry, marketValueEur: entry.eur, soldAtDay: entry.day })),
                soldPlots: of('plot').map(entry => ({ planCid: entry.plan, key: entry.key, areaM2: entry.areaM2, priceEur: entry.eur, soldAtDay: entry.day })),
                expropriations: of('expropriation').map(entry => ({ ...entry, costEur: -entry.eur, startedDay: entry.day, durationDays: EXPROPRIATION_DAYS })),
                planCharges: [...plans.values()],
            };
            return view;
        }

        const isAcquired = (item, day = state.day) => day >= item.startedDay + item.durationDays;

        function getState() {
            const { expropriations, ...rest } = lists();
            return {
                ...totals, ...rest,
                expropriations: expropriations.map(item => ({ ...item, status: isAcquired(item) ? 'completed' : 'pending' })),
                version: state.version, openingEur: state.openingEur, simulationActive: state.simulationActive, infiniteMoney: state.infiniteMoney,
                simDaysElapsed: state.day, params: state.params, standard: isStandard(), started: started(),
                entries: state.entries, months: state.months, loans: state.loans,
                budgetConstrained: isBudgetConstrained(),
                totalDebtEur: totalDebtEur(),
                annualDebtServiceEur: state.loans.reduce((sum, loan) => sum + loan.monthlyEur * 12, 0),
                remainingBorrowCapacityEur: Math.max(0, param('debtLimitEur') - totalDebtEur()),
                currentYear: 1 + Math.floor(state.day / DAYS_PER_YEAR),
                dayOfYear: 1 + Math.floor(state.day % DAYS_PER_YEAR),
            };
        }

        // Played at the standard settings and with a budget from its first day to now.
        const isStandard = () => !Object.keys(state.params).length && !state.entries.some(entry => entry.type === 'param')
            && state.months.every(month => month[1] > 0);

        // Whether the simulation is running now is the page's business, not the saved game's.
        const serialize = () => JSON.parse(JSON.stringify({ ...state, simulationActive: undefined, day: keptDay(state.day) }));

        const hasSavedActivity = () => state.entries.some(entry => entry.eur) || state.infiniteMoney === false || Object.keys(state.params).length > 0;

        function loadSnapshot(snapshot, { keepSimulationActive = false, emitChange = true } = {}) {
            const active = keepSimulationActive ? state.simulationActive : false;
            use(readState(snapshot, active));
            if (keepSimulationActive) state.simulationActive = active;
            if (emitChange) emit('load');
            return getState();
        }

        function setSimulationActive(enabled) {
            if (state.simulationActive === Boolean(enabled)) return getState();
            state.simulationActive = Boolean(enabled);
            emit('mode');
            return getState();
        }

        function setInfiniteMoney(enabled) {
            if (state.infiniteMoney === Boolean(enabled)) return getState();
            state.infiniteMoney = Boolean(enabled);
            // The game starts with its budget. Time spent trying things out before any money moved is not part of it.
            if (!state.infiniteMoney && started() && state.entries.every(entry => !entry.eur)) use(emptyState(state));
            emit('mode');
            return getState();
        }

        // A change made once the game runs is part of its story; one before that is how it starts.
        function setParam(key, value) {
            const next = PARAMS.clamp(key, Number(value));
            const from = param(key);
            if (next === from) return false;
            if (started()) {
                const same = state.entries.findLast(entry => entry.type === 'param' && entry.key === key);
                if (same && monthOf(same.day) === monthOf(state.day)) {
                    same.value = next;
                    if (same.from === next) state.entries.splice(state.entries.indexOf(same), 1);
                } else add({ type: 'param', key, from, value: next });
            }
            state.params = PARAMS.changed({ ...state.params, [key]: next });
            if (key === 'openingEur' && !started()) use({ ...state, openingEur: next });
            view = null;
            emit('param');
            return true;
        }

        function canAfford(costEur) {
            const requiredEur = positive(Number(costEur));
            const ok = !isBudgetConstrained() || requiredEur <= 0 || totals.cashEur + 1 >= requiredEur;
            return { ok, requiredEur, availableEur: totals.cashEur, shortfallEur: ok ? 0 : requiredEur - totals.cashEur };
        }

        // The build budget has paid this much for what stands on the map now; the
        // difference from before is spent or comes back.
        function setBuildSpend(totalEur) {
            const change = Math.max(0, whole(totalEur)) - totals.buildSpendEur;
            if (!change) return 0;
            merge('build', -change);
            emit('build');
            return change;
        }

        // Pays one month's loan instalments, interest first.
        function payLoans() {
            let paidEur = 0;
            for (const loan of state.loans) {
                const owedEur = loan.remainingEur + Math.round(loan.remainingEur * loan.rate / 12);
                const payment = Math.min(loan.monthlyEur, owedEur);
                loan.remainingEur = owedEur - payment;
                paidEur += payment;
            }
            state.loans = state.loans.filter(loan => loan.remainingEur > 0);
            return paidEur;
        }

        // This month's part of a year's sum in whole euros; twelve of them make exactly the year.
        function monthShare(annualEur) {
            const month = state.months.length % 12, eur = positive(annualEur);
            return Math.round(eur * (month + 1) / 12) - Math.round(eur * month / 12);
        }

        // Moves the calendar. Every month that ends on the way is counted by itself: `monthly(day)` says what the
        // network then earns and costs in a year, whom it reaches, and what each plan owes by that day.
        function advance(days, monthly = () => ({})) {
            if (!(Number.isFinite(days) && days > 0)) return { months: 0, completedExpropriations: [] };
            const before = state.day, target = state.day + days;
            let closed = 0;
            while (state.months.length < MAX_MONTHS && monthOf(target) > state.months.length) {
                state.day = (state.months.length + 1) * DAYS_PER_MONTH;
                const { annualFareEur = 0, annualOperatingCostEur = 0, residents = 0, jobs = 0, ridersPerDay = 0, bills = [] } = monthly(state.day) || {};
                const moves = state.infiniteMoney ? [0, 0, 0, 0]
                    : [monthShare(annualFareEur), monthShare(param('transferEur')), monthShare(annualOperatingCostEur), payLoans()];
                MONTH_TOTALS.forEach((total, index) => count(total, total[1] * moves[index]));
                state.months.push([...moves, ...[residents, jobs, ridersPerDay].map(value => positive(whole(value)))]);
                for (const bill of bills) settlePlan(bill);
                closed += 1;
            }
            state.day = target;
            const completedExpropriations = lists().expropriations.filter(item => isAcquired(item) && !isAcquired(item, before));
            emit(completedExpropriations.length ? 'expropriation-complete' : 'tick');
            return { months: closed, completedExpropriations };
        }

        // What has fallen due between a plan and the city: charges for its plots, or its streets, parks and squares and the
        // property bought for them. Each is settled once, at the price of that month, also when the plan is taken off
        // the project and added again. With infinite money it is free for good. The balance may go below zero.
        function settlePlan({ type, plan, items }) {
            const settled = lists().planCharges.find(item => item.planCid === plan)?.settled[type];
            const due = items.filter(({ key }) => !settled?.has(key));
            if (!due.length) return;
            const eur = state.infiniteMoney ? 0 : ENTRY_TOTALS[type][1] * due.reduce((sum, item) => sum + whole(item.eur), 0);
            merge(type, eur, { plan }, due.map(({ key }) => key));
        }

        function takeLoan(amountEur) {
            const amount = whole(Number(amountEur));
            if (amount <= 0) return { ok: false, reason: 'invalid-amount' };
            const roomEur = Math.max(0, param('debtLimitEur') - totalDebtEur());
            if (amount > roomEur) return { ok: false, reason: 'debt-limit', remainingCapacityEur: roomEur };
            const rate = param('loanRate') / 100;
            state.loans.push({ remainingEur: amount, rate, monthlyEur: monthlyPayment(amount, rate, param('loanYears') * 12) });
            add({ type: 'loan', eur: amount });
            emit();
            return { ok: true };
        }

        function repayLoan(amountEur) {
            const requested = whole(Number(amountEur)), debt = totalDebtEur();
            if (requested <= 0 || debt <= 0) return { ok: false, reason: 'nothing-to-repay' };
            const repaidEur = Math.min(requested, debt, Math.floor(totals.cashEur));
            if (repaidEur <= 0) return { ok: false, reason: 'insufficient-cash' };
            let left = repaidEur;
            for (const loan of state.loans) {
                const cut = Math.min(loan.remainingEur, left);
                loan.remainingEur -= cut;
                left -= cut;
            }
            state.loans = state.loans.filter(loan => loan.remainingEur > 0);
            merge('repay', -repaidEur);
            emit();
            return { ok: true, repaidEur };
        }

        const isParcelSold = parcelId => lists().soldParcels.some(parcel => parcel.parcelId === Number(parcelId));
        const getParcelExpropriation = parcelId => getState().expropriations.find(parcel => parcel.parcelId === Number(parcelId)) || null;
        const aboutParcel = parcel => ({ parcelId: Number(parcel.parcel_id), parcelNumber: parcel.parcel_number || null, district: parcel.district || null,
            areaM2: Number(parcel.area_m2) || 0, geometry: parcel.geometry || null });

        function sellCityParcel(parcel, priceEur) {
            if (!Number.isFinite(Number(parcel?.parcel_id))) return { ok: false, reason: 'invalid-parcel' };
            if (!parcel.is_sellable) return { ok: false, reason: 'not-sellable' };
            if (isParcelSold(parcel.parcel_id)) return { ok: false, reason: 'already-sold' };
            if (!(whole(priceEur) > 0)) return { ok: false, reason: 'no-valuation' };
            const sale = add({ type: 'parcel', eur: whole(priceEur), ...aboutParcel(parcel) });
            emit();
            return { ok: true, sale };
        }

        // The city's part of plots in a UGT plan, at their price with the plan's building rights.
        function sellPlanPlots(plan, plots) {
            const sold = new Set(lists().soldPlots.filter(plot => plot.planCid === plan).map(plot => plot.key));
            const sales = plots.filter(plot => !sold.has(plot.key) && plot.priceEur > 0)
                .map(plot => add({ type: 'plot', eur: whole(plot.priceEur), plan, key: plot.key, areaM2: plot.areaM2 }));
            if (sales.length) emit();
            return { ok: sales.length > 0, count: sales.length, totalEur: sales.reduce((sum, sale) => sum + sale.eur, 0) };
        }

        function startExpropriation(parcel, costEur) {
            if (!Number.isFinite(Number(parcel?.parcel_id))) return { ok: false, reason: 'invalid-parcel' };
            if (parcel.is_city_owned || parcel.is_public) return { ok: false, reason: 'already-public' };
            if (getParcelExpropriation(parcel.parcel_id)) return { ok: false, reason: 'already-in-progress' };
            const cost = whole(costEur);
            if (cost <= 0) return { ok: false, reason: 'no-valuation' };
            if (isBudgetConstrained() && totals.cashEur < cost) return { ok: false, reason: 'insufficient-cash', shortfallEur: cost - totals.cashEur };
            const expropriation = add({ type: 'expropriation', eur: -cost, ...aboutParcel(parcel) });
            emit('expropriation');
            return { ok: true, expropriation };
        }

        // A new game with the same settings.
        function reset() {
            use(emptyState(state));
            emit('reset');
            return getState();
        }

        return { getState, serialize, hasSavedActivity, loadSnapshot, setSimulationActive, setInfiniteMoney, param, setParam, canAfford, setBuildSpend, advance,
            takeLoan, repayLoan, isParcelSold, getParcelExpropriation, sellCityParcel, sellPlanPlots, startExpropriation, reset };
    }

    return Object.freeze({ DAYS_PER_YEAR, DAYS_PER_MONTH, EXPROPRIATION_DAYS, ENTRY_TOTALS, ANNUAL_OPERATING_COSTS, VEHICLE_PRICE_EUR,
        monthOf, keptDay, monthlyPayment, computeAnnualOperatingCostEur, createBuildLedger, createController });
});
