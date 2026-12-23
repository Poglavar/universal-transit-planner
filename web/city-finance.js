// Municipal tracked-transport build budget and Fund-mode state engine.
// Pure UMD module (runs in Node tests and classic browser scripts).
// Tracks (for newly built infrastructure & vehicles only; existing transit operator budget is separate):
//   - Tracked transport build budget cash balance
//   - Fare earnings, operating costs, annual city budget transfers (20M EUR/yr),
//     municipal loans, and market-value sales of city-owned parcels
//   - Tentative 1-year (365 sim-day) expropriations on non-city parcels
//   - Unified Simulation mode (OFF by default): when active, simulation runs,
//     Fund tab unlocks, and construction is constrained by available cash.
//   - Cash may go below zero: running costs, loan payments and dearer routes are
//     still owed. Nothing new can be built until it is positive again.
//   - With infinite money the calendar runs but no money moves.
(function initCityFinance(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__cityFinance = api;
})(typeof window !== 'undefined' ? window : globalThis, function cityFinanceFactory() {
    'use strict';

    const ANNUAL_CITY_TRANSFER_EUR = 20_000_000;
    const INITIAL_BUDGET_EUR = 20_000_000;
    const LOAN_ANNUAL_INTEREST_RATE = 0.04;
    const LOAN_TERM_YEARS = 15;
    const MAX_TOTAL_DEBT_EUR = 200_000_000;
    const DAYS_PER_YEAR = 365;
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

    function annualAnnuityPayment(principalEur, annualRate, years) {
        const p = Math.max(0, Number(principalEur) || 0);
        if (p <= 0 || years <= 0) return 0;
        if (!(annualRate > 0)) return p / years;
        const factor = Math.pow(1 + annualRate, years);
        return (p * annualRate * factor) / (factor - 1);
    }

    function createInitialState({ simulationActive = false, gameMode = false, infiniteMoney = true } = {}) {
        return {
            version: 2,
            simulationActive: Boolean(simulationActive || gameMode),
            infiniteMoney: infiniteMoney !== false,
            cashEur: INITIAL_BUDGET_EUR,
            simDaysElapsed: 0,
            simEarningsEur: 0,
            operatingCostsEur: 0,
            cityTransfersEur: INITIAL_BUDGET_EUR,
            landSalesEur: 0,
            planChargesEur: 0,
            planWorksEur: 0,
            planPurchasesEur: 0,
            borrowedEur: 0,
            debtServicePaidEur: 0,
            buildSpendEur: 0,
            expropriationSpendEur: 0,
            nextLoanId: 1,
            nextExpropriationId: 1,
            loans: [],
            soldParcels: [],
            soldPlots: [], // plots of UGT plans: { planCid, key, areaM2, priceEur, soldAtDay }
            planCharges: [], // per UGT plan, development charges received, streets and parks paid for and private property bought for them: { planCid, paidEur, worksEur, purchaseEur }
            expropriations: [],
        };
    }

    function normalizeSnapshot(initialSnapshot, fallbackActive = false) {
        if (!initialSnapshot || typeof initialSnapshot !== 'object') {
            return createInitialState({ simulationActive: fallbackActive, infiniteMoney: true });
        }
        const raw = cloneState(initialSnapshot);
        const active = raw.simulationActive !== undefined
            ? Boolean(raw.simulationActive)
            : raw.gameMode !== undefined
                ? Boolean(raw.gameMode)
                : Boolean(fallbackActive);
        const infinite = raw.infiniteMoney !== undefined ? Boolean(raw.infiniteMoney) : true;
        const state = createInitialState({ simulationActive: active, infiniteMoney: infinite });
        // A saved budget is public content anyone can submit: take only the known
        // fields, each as the type it should be.
        for (const [key, initial] of Object.entries(state)) {
            if (typeof initial !== 'number' || key === 'version') continue;
            const value = finite(raw[key], initial);
            state[key] = key === 'cashEur' ? value : Math.max(0, value);
        }
        // Budgets saved before loans were totalled: what the other sums leave unexplained.
        if (raw.borrowedEur === undefined && (records(raw.loans).length || state.debtServicePaidEur > 0)) {
            state.borrowedEur = Math.max(0, state.cashEur - explainedCashEur(state));
        }
        state.loans = records(raw.loans).map((loan, index) => ({
            id: index + 1,
            principalEur: positive(loan.principalEur),
            remainingEur: positive(loan.remainingEur),
            interestRate: Math.min(1, positive(loan.interestRate, LOAN_ANNUAL_INTEREST_RATE)),
            termYears: positive(loan.termYears, LOAN_TERM_YEARS),
            yearsRemaining: positive(loan.yearsRemaining, LOAN_TERM_YEARS),
            annualPaymentEur: positive(loan.annualPaymentEur),
            issuedDay: positive(loan.issuedDay),
        }));
        state.soldParcels = parcels(raw.soldParcels).map(({ source, ...parcel }) => ({
            ...parcel,
            marketValueEur: positive(source.marketValueEur),
            soldAtDay: positive(source.soldAtDay),
        }));
        const named = item => typeof item.planCid === 'string' && item.planCid.length <= 80;
        state.soldPlots = records(raw.soldPlots).filter(item => named(item) && typeof item.key === 'string').map(item => ({
            planCid: item.planCid, key: item.key.slice(0, 100), areaM2: positive(item.areaM2),
            priceEur: positive(item.priceEur), soldAtDay: positive(item.soldAtDay),
        }));
        state.planCharges = records(raw.planCharges).filter(named).map(item => ({
            planCid: item.planCid, paidEur: positive(item.paidEur), worksEur: positive(item.worksEur), purchaseEur: positive(item.purchaseEur),
        }));
        state.expropriations = parcels(raw.expropriations).map(({ source, ...parcel }, index) => ({
            id: index + 1,
            ...parcel,
            costEur: positive(source.costEur),
            startedDay: positive(source.startedDay),
            durationDays: positive(source.durationDays) || EXPROPRIATION_DAYS,
            status: source.status === 'completed' ? 'completed' : 'pending',
            completedDay: source.completedDay == null ? null : positive(source.completedDay),
        }));
        state.nextLoanId = state.loans.length + 1;
        state.nextExpropriationId = state.expropriations.length + 1;
        return state;
    }

    // The balance is these sums together; the Fund panel lists each of them.
    function explainedCashEur(state) {
        return state.cityTransfersEur + state.simEarningsEur + state.landSalesEur + state.planChargesEur + state.borrowedEur
            - state.planWorksEur - state.planPurchasesEur - state.operatingCostsEur - state.debtServicePaidEur - state.expropriationSpendEur - state.buildSpendEur;
    }

    const MAX_SAVED_RECORDS = 2000;

    function finite(value, fallback = 0) {
        return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
    }

    function positive(value, fallback = 0) {
        return Math.max(0, finite(value, fallback));
    }

    function records(list) {
        return Array.isArray(list)
            ? list.filter(item => item && typeof item === 'object').slice(0, MAX_SAVED_RECORDS)
            : [];
    }

    function parcels(list) {
        const label = value => (typeof value === 'string' ? value.slice(0, 80) : null);
        return records(list).filter(item => Number.isFinite(item.parcelId)).map(source => ({
            source,
            parcelId: source.parcelId,
            parcelNumber: label(source.parcelNumber),
            district: label(source.district),
            areaM2: positive(source.areaM2),
            geometry: isAreaGeometry(source.geometry) ? source.geometry : null,
        }));
    }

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

    // What the budget has paid for each object on the map (route, station, transfer,
    // the trains of a line). An object
    // keeps the part of its price that was free (built with infinite money, or
    // already there when the project was opened), so whatever changes its price
    // later (a tunnel, an undo, a removal) moves only money the budget really paid.
    function createBuildLedger() {
        const entries = new WeakMap();
        const priceOf = object => Math.max(0, Number(object.cost) || 0);
        const entryOf = object => {
            if (!entries.has(object)) entries.set(object, { freeEur: 0, paidEur: 0 });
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
                entryOf(part).freeEur = total > 0 ? freeEur * (Number(part.lengthKm) || 0) / total : freeEur / parts.length;
            }
        }

        // An object taken off the map and made again as a new one is still the same purchase.
        function carry(from, to) {
            entries.set(to, { ...entryOf(from) });
        }

        return { settle, setPaid, split, carry, paidFor: object => entryOf(object).paidEur };
    }

    function cloneState(state) {
        return JSON.parse(JSON.stringify(state));
    }

    function totalDebtEur(state) {
        return (state?.loans || []).reduce((sum, loan) => sum + Math.max(0, Number(loan.remainingEur) || 0), 0);
    }

    function totalAnnualDebtServiceEur(state) {
        return (state?.loans || []).reduce(
            (sum, loan) => sum + (loan.remainingEur > 1 ? Math.max(0, Number(loan.annualPaymentEur) || 0) : 0),
            0,
        );
    }

    function createController(initialSnapshot = null, { onChange = null } = {}) {
        let state = normalizeSnapshot(initialSnapshot, false);

        function emit(reason = 'mutation') {
            if (typeof onChange === 'function') onChange(getState(), reason);
        }

        function isBudgetConstrained() {
            return Boolean(state.simulationActive && !state.infiniteMoney);
        }

        function getState() {
            return {
                ...state,
                gameMode: isBudgetConstrained(),
                budgetConstrained: isBudgetConstrained(),
                totalDebtEur: totalDebtEur(state),
                annualDebtServiceEur: totalAnnualDebtServiceEur(state),
                remainingBorrowCapacityEur: Math.max(0, MAX_TOTAL_DEBT_EUR - totalDebtEur(state)),
                currentYear: 1 + Math.floor(state.simDaysElapsed / DAYS_PER_YEAR),
                dayOfYear: 1 + Math.floor(state.simDaysElapsed % DAYS_PER_YEAR),
            };
        }

        function serialize() {
            return cloneState(state);
        }

        function hasSavedActivity() {
            return (
                state.soldParcels.length > 0 ||
                state.soldPlots.length > 0 ||
                state.planChargesEur > 0 ||
                state.planWorksEur > 0 ||
                state.planPurchasesEur > 0 ||
                state.expropriations.length > 0 ||
                state.loans.length > 0 ||
                state.buildSpendEur > 0 ||
                state.simEarningsEur > 0 ||
                state.operatingCostsEur > 0 ||
                state.infiniteMoney === false ||
                Math.abs(state.cashEur - INITIAL_BUDGET_EUR) > 1
            );
        }

        function serializeForProject() {
            if (!hasSavedActivity()) return null;
            const snap = cloneState(state);
            delete snap.gameMode;
            return snap;
        }

        function loadSnapshot(snapshot, { keepSimulationActive = false, emitChange = true } = {}) {
            const fallbackActive = keepSimulationActive ? state.simulationActive : false;
            state = normalizeSnapshot(snapshot, fallbackActive);
            if (keepSimulationActive) state.simulationActive = fallbackActive;
            if (emitChange) emit('load');
            return getState();
        }

        function setSimulationActive(enabled) {
            const next = Boolean(enabled);
            if (state.simulationActive === next) return getState();
            state.simulationActive = next;
            emit('mode');
            return getState();
        }

        function setInfiniteMoney(enabled) {
            const next = Boolean(enabled);
            if (state.infiniteMoney === next) return getState();
            state.infiniteMoney = next;
            emit('mode');
            return getState();
        }

        function canAfford(costEur) {
            const cost = Math.max(0, Number(costEur) || 0);
            if (!isBudgetConstrained() || cost <= 0) {
                return { ok: true, requiredEur: cost, availableEur: state.cashEur, shortfallEur: 0 };
            }
            if (state.cashEur + 1 >= cost) {
                return { ok: true, requiredEur: cost, availableEur: state.cashEur, shortfallEur: 0 };
            }
            return {
                ok: false,
                requiredEur: cost,
                availableEur: state.cashEur,
                shortfallEur: Math.max(0, cost - state.cashEur),
            };
        }

        // The build budget has paid this much for what stands on the map now; the
        // difference from before is spent or comes back.
        function setBuildSpend(totalEur) {
            const total = Math.max(0, Number(totalEur) || 0);
            const change = total - state.buildSpendEur;
            if (Math.abs(change) < 0.5) return 0;
            state.cashEur -= change;
            state.buildSpendEur = total;
            emit('build');
            return change;
        }

        function settleDays(deltaDays, { annualFareEur = 0, annualOperatingCostEur = 0, reason = 'tick' } = {}) {
            if (!Number.isFinite(deltaDays) || deltaDays <= 0) return { completedExpropriations: [] };
            const yearFrac = deltaDays / DAYS_PER_YEAR;
            state.simDaysElapsed += deltaDays;
            const money = state.infiniteMoney
                ? { fareEur: 0, transferEur: 0, operatingCostEur: 0, debtPaidEur: 0 }
                : settleMoney(yearFrac, { annualFareEur, annualOperatingCostEur });

            // Advance active expropriations (~1 year each)
            const completedExpropriations = [];
            for (const item of state.expropriations) {
                if (item.status === 'pending' && state.simDaysElapsed >= item.startedDay + item.durationDays) {
                    item.status = 'completed';
                    item.completedDay = state.simDaysElapsed;
                    completedExpropriations.push(item);
                }
            }

            emit(completedExpropriations.length > 0 ? 'expropriation-complete' : reason);
            return { ...money, completedExpropriations };
        }

        function settleMoney(yearFrac, { annualFareEur, annualOperatingCostEur }) {
            // Fares follow the same calendar as the costs they pay for.
            const fare = Math.max(0, Number(annualFareEur) || 0) * yearFrac;
            state.cashEur += fare;
            state.simEarningsEur += fare;

            // Annual tracked-transport transfer from city budget (20M EUR/yr)
            const transfer = ANNUAL_CITY_TRANSFER_EUR * yearFrac;
            state.cashEur += transfer;
            state.cityTransfersEur += transfer;

            // Operating & maintenance costs for newly built infrastructure & vehicles
            const opCost = Math.max(0, Number(annualOperatingCostEur) || 0) * yearFrac;
            if (opCost > 0) {
                state.cashEur -= opCost;
                state.operatingCostsEur += opCost;
            }

            // Loan amortization (interest + principal)
            let debtPaid = 0;
            const survivingLoans = [];
            for (const loan of state.loans) {
                if (loan.remainingEur <= 1) continue;
                const interest = loan.remainingEur * loan.interestRate * yearFrac;
                const scheduled = loan.annualPaymentEur * yearFrac;
                const maxTotal = loan.remainingEur + interest;
                const payment = Math.min(scheduled, maxTotal);
                const principalPaid = Math.max(0, payment - interest);
                loan.remainingEur = Math.max(0, loan.remainingEur - principalPaid);
                loan.yearsRemaining = Math.max(0, loan.yearsRemaining - yearFrac);
                debtPaid += payment;
                if (loan.remainingEur > 1) survivingLoans.push(loan);
            }
            state.loans = survivingLoans;
            if (debtPaid > 0) {
                state.cashEur -= debtPaid;
                state.debtServicePaidEur += debtPaid;
            }
            return { fareEur: fare, transferEur: transfer, operatingCostEur: opCost, debtPaidEur: debtPaid };
        }

        function advanceSimDays(deltaDays, { annualFareEur = 0, annualOperatingCostEur = 0 } = {}) {
            const days = Number(deltaDays);
            if (!Number.isFinite(days) || days <= 0) return null;
            return settleDays(days, { annualFareEur, annualOperatingCostEur });
        }

        function advanceOneYear({ annualFareEur = 0, annualOperatingCostEur = 0 } = {}) {
            return settleDays(DAYS_PER_YEAR, { annualFareEur, annualOperatingCostEur, reason: 'advance-year' });
        }

        function takeLoan(amountEur) {
            const amount = Math.round(Number(amountEur) || 0);
            if (amount <= 0) return { ok: false, reason: 'invalid-amount' };
            const currentDebt = totalDebtEur(state);
            if (currentDebt + amount > MAX_TOTAL_DEBT_EUR) {
                return {
                    ok: false,
                    reason: 'debt-limit',
                    remainingCapacityEur: Math.max(0, MAX_TOTAL_DEBT_EUR - currentDebt),
                };
            }
            const loan = {
                id: state.nextLoanId++,
                principalEur: amount,
                remainingEur: amount,
                interestRate: LOAN_ANNUAL_INTEREST_RATE,
                termYears: LOAN_TERM_YEARS,
                yearsRemaining: LOAN_TERM_YEARS,
                annualPaymentEur: Math.round(annualAnnuityPayment(amount, LOAN_ANNUAL_INTEREST_RATE, LOAN_TERM_YEARS)),
                issuedDay: state.simDaysElapsed,
            };
            state.loans.push(loan);
            state.cashEur += amount;
            state.borrowedEur += amount;
            emit();
            return { ok: true, loan };
        }

        function repayLoan(amountEur) {
            const requested = Math.round(Number(amountEur) || 0);
            const debt = totalDebtEur(state);
            if (requested <= 0 || debt <= 0) return { ok: false, reason: 'nothing-to-repay' };
            const payable = Math.min(requested, debt, Math.floor(state.cashEur));
            if (payable <= 0) return { ok: false, reason: 'insufficient-cash' };
            let remainingToApply = payable;
            const surviving = [];
            for (const loan of state.loans) {
                if (remainingToApply > 0 && loan.remainingEur > 0) {
                    const cut = Math.min(loan.remainingEur, remainingToApply);
                    loan.remainingEur -= cut;
                    remainingToApply -= cut;
                }
                if (loan.remainingEur > 1) surviving.push(loan);
            }
            state.loans = surviving;
            state.cashEur -= payable;
            state.debtServicePaidEur += payable;
            emit();
            return { ok: true, repaidEur: payable };
        }

        function isParcelSold(parcelId) {
            return state.soldParcels.some(p => Number(p.parcelId) === Number(parcelId));
        }

        function getParcelExpropriation(parcelId) {
            return state.expropriations.find(p => Number(p.parcelId) === Number(parcelId)) || null;
        }

        function sellCityParcel(parcel) {
            if (!parcel || !Number.isFinite(Number(parcel.parcel_id))) {
                return { ok: false, reason: 'invalid-parcel' };
            }
            if (!parcel.is_sellable) {
                return { ok: false, reason: 'not-sellable' };
            }
            if (isParcelSold(parcel.parcel_id)) {
                return { ok: false, reason: 'already-sold' };
            }
            const value = Math.round(Number(parcel.market_value_eur) || 0);
            if (value <= 0) return { ok: false, reason: 'no-valuation' };
            const sale = {
                parcelId: Number(parcel.parcel_id),
                parcelNumber: parcel.parcel_number || null,
                district: parcel.district || null,
                areaM2: Number(parcel.area_m2) || 0,
                marketValueEur: value,
                soldAtDay: state.simDaysElapsed,
                geometry: parcel.geometry || null,
            };
            state.soldParcels.push(sale);
            state.cashEur += value;
            state.landSalesEur += value;
            emit();
            return { ok: true, sale };
        }

        // The city's part of plots in a UGT plan, at their price with the plan's building rights.
        function sellPlanPlots(planCid, plots) {
            const sold = new Set(state.soldPlots.filter(plot => plot.planCid === planCid).map(plot => plot.key));
            const sales = plots.filter(plot => !sold.has(plot.key) && plot.priceEur > 0).map(plot => ({
                planCid, key: plot.key, areaM2: plot.areaM2, priceEur: plot.priceEur, soldAtDay: state.simDaysElapsed,
            }));
            const totalEur = sales.reduce((sum, sale) => sum + sale.priceEur, 0);
            if (!sales.length) return { ok: false, count: 0, totalEur };
            state.soldPlots.push(...sales);
            state.cashEur += totalEur;
            state.landSalesEur += totalEur;
            emit();
            return { ok: true, count: sales.length, totalEur };
        }

        // What a plan owes the city by now, or the city the plan. Each euro moves once, also when the
        // plan is taken off the project and added again.
        function settlePlan(planCid, field, dueEur) {
            let entry = state.planCharges.find(item => item.planCid === planCid);
            const owedEur = dueEur - (entry?.[field] || 0);
            if (!(owedEur > 0)) return 0;
            if (!entry) state.planCharges.push(entry = { planCid, paidEur: 0, worksEur: 0, purchaseEur: 0 });
            entry[field] += owedEur;
            return owedEur;
        }

        function collectPlanCharges(planCid, dueEur) {
            const owedEur = settlePlan(planCid, 'paidEur', dueEur);
            if (!owedEur) return 0;
            state.cashEur += owedEur;
            state.planChargesEur += owedEur;
            emit('tick');
            return owedEur;
        }

        // Streets, parks and squares, and the private property under them, are paid like running costs: the
        // balance may go below zero.
        function payForPlan(planCid, field, total, dueEur) {
            const owedEur = settlePlan(planCid, field, dueEur);
            if (!owedEur) return 0;
            state.cashEur -= owedEur;
            state[total] += owedEur;
            emit('tick');
            return owedEur;
        }
        const payPlanWorks = (planCid, dueEur) => payForPlan(planCid, 'worksEur', 'planWorksEur', dueEur);
        const payPlanPurchases = (planCid, dueEur) => payForPlan(planCid, 'purchaseEur', 'planPurchasesEur', dueEur);

        // The owner is paid for the buildings too; the city sells its own parcels at the land's value,
        // since its buildings are mostly run down.
        const expropriationCostEur = parcel => Math.round((Number(parcel.market_value_eur) || 0) + (Number(parcel.buildings_value_eur) || 0));

        function startExpropriation(parcel) {
            if (!parcel || !Number.isFinite(Number(parcel.parcel_id))) {
                return { ok: false, reason: 'invalid-parcel' };
            }
            if (parcel.is_city_owned || parcel.is_public) {
                return { ok: false, reason: 'already-public' };
            }
            if (getParcelExpropriation(parcel.parcel_id)) {
                return { ok: false, reason: 'already-in-progress' };
            }
            const landEur = Math.round(Number(parcel.market_value_eur) || 0);
            if (landEur <= 0) return { ok: false, reason: 'no-valuation' };
            const cost = expropriationCostEur(parcel);
            if (isBudgetConstrained() && state.cashEur < cost) {
                return {
                    ok: false,
                    reason: 'insufficient-cash',
                    shortfallEur: cost - state.cashEur,
                };
            }
            const entry = {
                id: state.nextExpropriationId++,
                parcelId: Number(parcel.parcel_id),
                parcelNumber: parcel.parcel_number || null,
                district: parcel.district || null,
                areaM2: Number(parcel.area_m2) || 0,
                costEur: cost,
                startedDay: state.simDaysElapsed,
                durationDays: EXPROPRIATION_DAYS,
                status: 'pending',
                completedDay: null,
                geometry: parcel.geometry || null,
            };
            state.expropriations.push(entry);
            state.cashEur -= cost;
            state.expropriationSpendEur += cost;
            emit('expropriation');
            return { ok: true, expropriation: entry };
        }

        function reset() {
            const keepActive = state.simulationActive;
            const keepInfinite = state.infiniteMoney;
            state = createInitialState({ simulationActive: keepActive, infiniteMoney: keepInfinite });
            emit('reset');
            return getState();
        }

        return {
            getState,
            serialize,
            serializeForProject,
            hasSavedActivity,
            loadSnapshot,
            setSimulationActive,
            setInfiniteMoney,
            setGameMode: setSimulationActive,
            canAfford,
            setBuildSpend,
            advanceSimDays,
            advanceOneYear,
            takeLoan,
            repayLoan,
            isParcelSold,
            getParcelExpropriation,
            sellCityParcel,
            sellPlanPlots,
            collectPlanCharges,
            payPlanWorks,
            payPlanPurchases,
            startExpropriation,
            expropriationCostEur,
            reset,
        };
    }

    return Object.freeze({
        ANNUAL_CITY_TRANSFER_EUR,
        INITIAL_BUDGET_EUR,
        LOAN_ANNUAL_INTEREST_RATE,
        LOAN_TERM_YEARS,
        MAX_TOTAL_DEBT_EUR,
        DAYS_PER_YEAR,
        EXPROPRIATION_DAYS,
        ANNUAL_OPERATING_COSTS,
        VEHICLE_PRICE_EUR,
        annualAnnuityPayment,
        computeAnnualOperatingCostEur,
        createInitialState,
        createBuildLedger,
        createController,
    });
});
