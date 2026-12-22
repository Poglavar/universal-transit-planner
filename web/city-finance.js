// Municipal tracked-transport build budget and Fund-mode state engine.
// Pure UMD module (runs in Node tests and classic browser scripts).
// Tracks (for newly built infrastructure & vehicles only; existing transit operator budget is separate):
//   - Tracked transport build budget cash balance
//   - Fare earnings, operating costs, annual city budget transfers (20M EUR/yr),
//     municipal loans, and market-value sales of city-owned parcels
//   - Tentative 1-year (365 sim-day) expropriations on non-city parcels
//   - Unified Simulation mode (OFF by default): when active, simulation runs,
//     Fund tab unlocks, and construction is constrained by available cash.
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
            debtServicePaidEur: 0,
            buildSpendEur: 0,
            expropriationSpendEur: 0,
            nextLoanId: 1,
            nextExpropriationId: 1,
            loans: [],
            soldParcels: [],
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
        return {
            ...createInitialState({ simulationActive: active, infiniteMoney: infinite }),
            ...raw,
            version: 2,
            simulationActive: active,
            infiniteMoney: infinite,
            operatingCostsEur: Math.max(0, Number(raw.operatingCostsEur) || 0),
            loans: Array.isArray(raw.loans) ? raw.loans : [],
            soldParcels: Array.isArray(raw.soldParcels) ? raw.soldParcels : [],
            expropriations: Array.isArray(raw.expropriations) ? raw.expropriations : [],
        };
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
                state.expropriations.length > 0 ||
                state.loans.length > 0 ||
                state.buildSpendEur > 0 ||
                state.simEarningsEur > 0 ||
                state.operatingCostsEur > 0 ||
                state.simDaysElapsed > 0 ||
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

        function spendForBuild(costEur) {
            const cost = Math.max(0, Number(costEur) || 0);
            if (cost <= 0) return { ok: true, spentEur: 0 };
            const check = canAfford(cost);
            if (!check.ok) return check;
            if (isBudgetConstrained()) {
                state.cashEur = Math.max(0, state.cashEur - cost);
                state.buildSpendEur += cost;
                emit('build');
            }
            return { ok: true, spentEur: isBudgetConstrained() ? cost : 0 };
        }

        function refundForRemoval(amountEur) {
            const refund = Math.max(0, Number(amountEur) || 0);
            if (!isBudgetConstrained() || refund <= 0) return { ok: true, refundedEur: 0 };
            state.cashEur += refund;
            state.buildSpendEur = Math.max(0, state.buildSpendEur - refund);
            emit('refund');
            return { ok: true, refundedEur: refund };
        }

        function recordSimEarnings(deltaEur) {
            const delta = Number(deltaEur);
            if (!Number.isFinite(delta) || delta <= 0) return false;
            state.cashEur += delta;
            state.simEarningsEur += delta;
            emit('tick');
            return true;
        }

        function settleDays(deltaDays, { annualOperatingCostEur = 0, emitChange = true, reason = 'tick' } = {}) {
            if (!Number.isFinite(deltaDays) || deltaDays <= 0) return { completedExpropriations: [] };
            const yearFrac = deltaDays / DAYS_PER_YEAR;
            state.simDaysElapsed += deltaDays;

            // Annual tracked-transport transfer from city budget (20M EUR/yr)
            const transfer = ANNUAL_CITY_TRANSFER_EUR * yearFrac;
            state.cashEur += transfer;
            state.cityTransfersEur += transfer;

            // Operating & maintenance costs for newly built infrastructure & vehicles
            const opCost = Math.max(0, Number(annualOperatingCostEur) || 0) * yearFrac;
            if (opCost > 0) {
                state.cashEur = Math.max(0, state.cashEur - opCost);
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
                state.cashEur = Math.max(0, state.cashEur - debtPaid);
                state.debtServicePaidEur += debtPaid;
            }

            // Advance active expropriations (~1 year each)
            const completedExpropriations = [];
            for (const item of state.expropriations) {
                if (item.status === 'pending' && state.simDaysElapsed >= item.startedDay + item.durationDays) {
                    item.status = 'completed';
                    item.completedDay = state.simDaysElapsed;
                    completedExpropriations.push(item);
                }
            }

            if (emitChange) emit(completedExpropriations.length > 0 ? 'expropriation-complete' : reason);
            return { transferEur: transfer, operatingCostEur: opCost, debtPaidEur: debtPaid, completedExpropriations };
        }

        function advanceSimDays(deltaDays, { annualOperatingCostEur = 0 } = {}) {
            const days = Number(deltaDays);
            if (!Number.isFinite(days) || days <= 0) return null;
            return settleDays(days, { annualOperatingCostEur, emitChange: true, reason: 'tick' });
        }

        function advanceSimHours(deltaSimHours, { annualOperatingCostEur = 0 } = {}) {
            const hours = Number(deltaSimHours);
            if (!Number.isFinite(hours) || hours <= 0) return null;
            return settleDays(hours / 24, { annualOperatingCostEur, emitChange: true, reason: 'tick' });
        }

        function advanceOneYear({ annualFareProjectionEur = 0, annualOperatingCostEur = 0 } = {}) {
            const fare = Math.max(0, Number(annualFareProjectionEur) || 0);
            if (fare > 0) {
                state.cashEur += fare;
                state.simEarningsEur += fare;
            }
            const result = settleDays(DAYS_PER_YEAR, { annualOperatingCostEur, emitChange: true, reason: 'advance-year' });
            return { ...result, fareEur: fare };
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
            const cost = Math.round(Number(parcel.market_value_eur) || 0);
            if (cost <= 0) return { ok: false, reason: 'no-valuation' };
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
            state.cashEur = Math.max(0, state.cashEur - cost);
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
            spendForBuild,
            refundForRemoval,
            recordSimEarnings,
            advanceSimDays,
            advanceSimHours,
            advanceOneYear,
            takeLoan,
            repayLoan,
            isParcelSold,
            getParcelExpropriation,
            sellCityParcel,
            startExpropriation,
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
        annualAnnuityPayment,
        computeAnnualOperatingCostEur,
        createInitialState,
        createController,
    });
});
