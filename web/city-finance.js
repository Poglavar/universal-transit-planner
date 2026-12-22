// Municipal tracked-transport build budget and Fund-mode state engine.
// Pure UMD module (runs in Node tests and classic browser scripts).
// Tracks:
//   - Tracked transport build budget cash balance
//   - Simulation fare earnings, annual city budget transfers (20M EUR/yr),
//     municipal loans, and market-value sales of city-owned parcels
//   - Tentative 1-year (365 sim-day) expropriations on non-city parcels
//   - Optional Game Mode (OFF by default) constraining builds to available cash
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

    function annualAnnuityPayment(principalEur, annualRate, years) {
        const p = Math.max(0, Number(principalEur) || 0);
        if (p <= 0 || years <= 0) return 0;
        if (!(annualRate > 0)) return p / years;
        const factor = Math.pow(1 + annualRate, years);
        return (p * annualRate * factor) / (factor - 1);
    }

    function createInitialState({ gameMode = false } = {}) {
        return {
            version: 1,
            gameMode: Boolean(gameMode),
            cashEur: INITIAL_BUDGET_EUR,
            simDaysElapsed: 0,
            simEarningsEur: 0,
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
        let state = createInitialState();
        if (initialSnapshot && typeof initialSnapshot === 'object') {
            state = {
                ...createInitialState(),
                ...cloneState(initialSnapshot),
                loans: Array.isArray(initialSnapshot.loans) ? cloneState(initialSnapshot.loans) : [],
                soldParcels: Array.isArray(initialSnapshot.soldParcels) ? cloneState(initialSnapshot.soldParcels) : [],
                expropriations: Array.isArray(initialSnapshot.expropriations) ? cloneState(initialSnapshot.expropriations) : [],
            };
        }

        function emit() {
            if (typeof onChange === 'function') onChange(getState());
        }

        function getState() {
            return {
                ...state,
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

        function setGameMode(enabled) {
            const next = Boolean(enabled);
            if (state.gameMode === next) return getState();
            state.gameMode = next;
            emit();
            return getState();
        }

        function canAfford(costEur) {
            const cost = Math.max(0, Number(costEur) || 0);
            if (!state.gameMode || cost <= 0) {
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
            if (state.gameMode) {
                state.cashEur = Math.max(0, state.cashEur - cost);
                state.buildSpendEur += cost;
                emit();
            }
            return { ok: true, spentEur: state.gameMode ? cost : 0 };
        }

        function refundForRemoval(amountEur) {
            const refund = Math.max(0, Number(amountEur) || 0);
            if (!state.gameMode || refund <= 0) return { ok: true, refundedEur: 0 };
            state.cashEur += refund;
            state.buildSpendEur = Math.max(0, state.buildSpendEur - refund);
            emit();
            return { ok: true, refundedEur: refund };
        }

        function recordSimEarnings(deltaEur) {
            const delta = Number(deltaEur);
            if (!Number.isFinite(delta) || delta <= 0) return false;
            state.cashEur += delta;
            state.simEarningsEur += delta;
            emit();
            return true;
        }

        function settleDays(deltaDays, { emitChange = true } = {}) {
            if (!Number.isFinite(deltaDays) || deltaDays <= 0) return { completedExpropriations: [] };
            const yearFrac = deltaDays / DAYS_PER_YEAR;
            state.simDaysElapsed += deltaDays;

            // Annual tracked-transport transfer from city budget (20M EUR/yr)
            const transfer = ANNUAL_CITY_TRANSFER_EUR * yearFrac;
            state.cashEur += transfer;
            state.cityTransfersEur += transfer;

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

            if (emitChange) emit();
            return { transferEur: transfer, debtPaidEur: debtPaid, completedExpropriations };
        }

        function advanceSimHours(deltaSimHours) {
            const hours = Number(deltaSimHours);
            if (!Number.isFinite(hours) || hours <= 0) return null;
            return settleDays(hours / 24, { emitChange: true });
        }

        function advanceOneYear({ annualFareProjectionEur = 0 } = {}) {
            const fare = Math.max(0, Number(annualFareProjectionEur) || 0);
            if (fare > 0) {
                state.cashEur += fare;
                state.simEarningsEur += fare;
            }
            const result = settleDays(DAYS_PER_YEAR, { emitChange: true });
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
            if (state.gameMode && state.cashEur < cost) {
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
            emit();
            return { ok: true, expropriation: entry };
        }

        function reset() {
            const keepGameMode = state.gameMode;
            state = createInitialState({ gameMode: keepGameMode });
            emit();
            return getState();
        }

        return {
            getState,
            serialize,
            setGameMode,
            canAfford,
            spendForBuild,
            refundForRemoval,
            recordSimEarnings,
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
        annualAnnuityPayment,
        createInitialState,
        createController,
    });
});
