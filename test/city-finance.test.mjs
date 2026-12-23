import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../web/city-finance.js', import.meta.url), 'utf8');

function loadFinance() {
    const module = { exports: {} };
    vm.runInNewContext(source, { module, globalThis: {} });
    return module.exports;
}

const finance = loadFinance();

test('infiniteMoney defaults to ON (unconstrained) and budget constrains builds once Simulation is ON and infiniteMoney is OFF', () => {
    const ctrl = finance.createController();
    assert.equal(ctrl.getState().simulationActive, false);
    assert.equal(ctrl.getState().infiniteMoney, true);
    assert.equal(ctrl.getState().budgetConstrained, false);
    assert.equal(ctrl.getState().cashEur, 20_000_000);
    assert.equal(ctrl.canAfford(500_000_000).ok, true);

    // Simulation ON + Infinite money ON => still unconstrained
    ctrl.setSimulationActive(true);
    assert.equal(ctrl.getState().budgetConstrained, false);
    assert.equal(ctrl.canAfford(500_000_000).ok, true);

    // Turn Infinite money OFF => budget limit enforced
    ctrl.setInfiniteMoney(false);
    assert.equal(ctrl.getState().budgetConstrained, true);
    assert.equal(ctrl.canAfford(15_000_000).ok, true);
    assert.equal(ctrl.canAfford(25_000_000).ok, false);
    assert.equal(ctrl.canAfford(25_000_000).shortfallEur, 5_000_000);

    ctrl.setBuildSpend(12_000_000);
    assert.equal(ctrl.getState().cashEur, 8_000_000);

    ctrl.setBuildSpend(8_000_000);
    assert.equal(ctrl.getState().cashEur, 12_000_000);
    assert.equal(ctrl.getState().buildSpendEur, 8_000_000);
});

// Values from the vm's own realm, made comparable.
const plain = value => JSON.parse(JSON.stringify(value));

function site() {
    const ledger = finance.createBuildLedger();
    const ctrl = finance.createController({ simulationActive: true, infiniteMoney: false, cashEur: 200e6 });
    const built = [];
    return {
        ledger, ctrl, built,
        cash: () => ctrl.getState().cashEur / 1e6,
        settle: () => ctrl.setBuildSpend(ledger.settle(built, { charge: ctrl.getState().budgetConstrained })),
    };
}

test('undoing or removing what the budget built returns exactly what it paid', () => {
    const { built, cash, settle } = site();
    const track = { cost: 30e6 };
    built.push(track); settle();
    assert.equal(cash(), 170);
    track.cost = 34e6; settle(); // a node dragged further out
    track.cost = 30e6; settle(); // and undone
    assert.equal(cash(), 170);
    built.pop(); settle(); // the route itself undone
    assert.equal(cash(), 200);
    built.push(track); settle(); // redone
    assert.equal(cash(), 170);
});

test('a tunnel is paid for when it is made, so removing it earns nothing', () => {
    const { built, cash, settle } = site();
    const track = { cost: 10e6 };
    built.push(track); settle();
    track.cost = 91e6; settle();
    assert.equal(cash(), 109);
    built.pop(); settle();
    assert.equal(cash(), 200);
});

test('what was built for free pays nothing out, only later paid work comes back', () => {
    const { ctrl, built, cash, settle } = site();
    const track = { cost: 40e6 };
    ctrl.setInfiniteMoney(true);
    built.push(track); settle();
    ctrl.setInfiniteMoney(false); settle();
    assert.equal(cash(), 200);
    track.cost = 60e6; settle();
    assert.equal(cash(), 180);
    built.pop(); settle();
    assert.equal(cash(), 200);

    const paused = { cost: 5e6 };
    ctrl.setSimulationActive(false);
    built.push(paused); settle();
    ctrl.setSimulationActive(true); settle();
    built.pop(); settle();
    assert.equal(cash(), 200);
});

test('a split route, new unit prices and a reopened project keep what was already paid', () => {
    const { ledger, built, cash, settle } = site();
    const free = { cost: 40e6, lengthKm: 4 };
    ledger.setPaid(free, 0); // already there when the project was opened
    built.push(free); settle();
    const halves = [{ cost: 10e6, lengthKm: 1 }, { cost: 30e6, lengthKm: 3 }];
    ledger.split(free, halves);
    built.splice(0, 1, ...halves); settle();
    assert.equal(cash(), 200);

    halves[0].cost = 25e6;
    ledger.setPaid(halves[0]); settle();
    assert.equal(cash(), 200);

    const reopened = { cost: 12e6 };
    ledger.setPaid(reopened, 9e6);
    assert.equal(ledger.settle([reopened], { charge: true }), 9e6);
});

test('costs the cash cannot cover are owed, and stop new building', () => {
    const ctrl = finance.createController({ simulationActive: true, infiniteMoney: false, cashEur: 1e6 });
    ctrl.advanceOneYear({ annualOperatingCostEur: 51e6 });
    assert.equal(Math.round(ctrl.getState().cashEur), -30e6);
    assert.equal(ctrl.canAfford(1).ok, false);
    assert.equal(ctrl.repayLoan(10e6).ok, false);
    ctrl.takeLoan(40e6);
    assert.equal(ctrl.canAfford(5e6).ok, true);
});

test('fares follow the budget calendar, and no money moves with infinite money', () => {
    const daily = finance.createController({ simulationActive: true, infiniteMoney: false });
    const yearly = finance.createController({ simulationActive: true, infiniteMoney: false });
    for (let day = 0; day < 365; day += 1) daily.advanceSimDays(1, { annualFareEur: 7.3e6 });
    yearly.advanceOneYear({ annualFareEur: 7.3e6 });
    assert.equal(Math.round(daily.getState().simEarningsEur), 7.3e6);
    assert.equal(Math.round(daily.getState().cashEur), Math.round(yearly.getState().cashEur));

    const free = finance.createController({ simulationActive: true, infiniteMoney: true });
    free.advanceOneYear({ annualFareEur: 7.3e6, annualOperatingCostEur: 90e6 });
    assert.equal(free.getState().cashEur, 20e6);
    assert.equal(free.getState().currentYear, 2);
    assert.equal(free.serializeForProject(), null);
});

test('a saved budget is read field by field, whatever it contains', () => {
    const hostile = '"><img src=x onerror=alert(1)>';
    const ctrl = finance.createController();
    ctrl.loadSnapshot({
        infiniteMoney: false, cashEur: 'lots', simDaysElapsed: -4, nextLoanId: hostile, extra: hostile,
        loans: [{ id: hostile, remainingEur: 'NaN', annualPaymentEur: 2e6 }, null],
        soldParcels: [{ parcelId: hostile }, { parcelId: 7, parcelNumber: {}, marketValueEur: 5e5, geometry: { type: 'Polygon', coordinates: 'no' } }],
        expropriations: [{ id: hostile, parcelId: 8, costEur: 1e6, status: hostile }],
    });
    const state = ctrl.serialize();
    assert.equal(JSON.stringify(state).includes('<img'), false);
    assert.equal(state.cashEur, 20e6);
    assert.equal(state.simDaysElapsed, 0);
    assert.deepEqual(plain(state.soldParcels.map(p => [p.parcelId, p.parcelNumber, p.geometry])), [[7, null, null]]);
    assert.deepEqual(plain(state.expropriations.map(p => [p.id, p.status, p.durationDays])), [[1, 'pending', 365]]);
    assert.deepEqual(plain(finance.createController(state).serialize()), plain(state));
});

test('city parcel sales, loans, annual 20M transfer, and 1-year expropriations update budget accurately', () => {
    const ctrl = finance.createController({ simulationActive: true, infiniteMoney: false });

    // 1. Sell city-owned parcel at market value
    const cityParcel = {
        parcel_id: 101,
        parcel_number: '50/1',
        district: 'CENTAR',
        area_m2: 2000,
        is_city_owned: true,
        is_public: true,
        is_sellable: true,
        market_value_eur: 1_200_000,
    };
    const sale = ctrl.sellCityParcel(cityParcel);
    assert.equal(sale.ok, true);
    assert.equal(ctrl.getState().cashEur, 21_200_000);
    assert.equal(ctrl.getState().landSalesEur, 1_200_000);
    // Cannot sell same parcel twice
    assert.equal(ctrl.sellCityParcel(cityParcel).ok, false);

    // 2. Municipal loan adds cash & respects debt limit
    const loan = ctrl.takeLoan(25_000_000);
    assert.equal(loan.ok, true);
    assert.equal(ctrl.getState().totalDebtEur, 25_000_000);
    assert.equal(ctrl.getState().cashEur, 46_200_000);
    assert.equal(ctrl.takeLoan(200_000_000).ok, false);

    // 3. Start 1-year expropriation on a private parcel
    const privateParcel = {
        parcel_id: 202,
        parcel_number: '88/3',
        district: 'WEST',
        area_m2: 1500,
        is_city_owned: false,
        is_public: false,
        is_sellable: false,
        market_value_eur: 600_000,
    };
    const exprop = ctrl.startExpropriation(privateParcel);
    assert.equal(exprop.ok, true);
    assert.equal(exprop.expropriation.status, 'pending');
    assert.equal(ctrl.getState().cashEur, 45_600_000);

    // 4. Advance 1 full year: +20M city transfer, -annual loan payment, expropriation completes
    const yearRes = ctrl.advanceOneYear();
    assert.equal(Math.round(yearRes.transferEur), 20_000_000);
    assert.equal(yearRes.completedExpropriations.length, 1);
    assert.equal(ctrl.getParcelExpropriation(202).status, 'completed');
    assert.ok(ctrl.getState().totalDebtEur < 25_000_000);
    assert.equal(ctrl.getState().currentYear, 2);

    // 5. Early loan repayment reduces debt
    const repay = ctrl.repayLoan(10_000_000);
    assert.equal(repay.ok, true);
    assert.ok(ctrl.getState().totalDebtEur < 15_000_000);
});

test('the city pays for the buildings on a parcel it expropriates, and sells its own at the land value', () => {
    const ctrl = finance.createController({ simulationActive: true, infiniteMoney: false });
    const parcel = { parcel_id: 1, area_m2: 500, market_value_eur: 100_000, buildings_value_eur: 75_000 };
    assert.equal(ctrl.startExpropriation(parcel).expropriation.costEur, 175_000);
    assert.equal(ctrl.sellCityParcel({ ...parcel, parcel_id: 2, is_sellable: true }).sale.marketValueEur, 100_000);
    assert.equal(ctrl.getState().cashEur, 20_000_000 - 175_000 + 100_000);
    assert.equal(ctrl.startExpropriation({ parcel_id: 3, market_value_eur: null, buildings_value_eur: 75_000 }).reason, 'no-valuation');
});

test('operating costs accrue for newly built infrastructure/vehicles and serialize into saved projects', () => {
    const annualOp = finance.computeAnnualOperatingCostEur({
        tracks: [{ id: 1, gauge: 'g1000', lengthKm: 5 }],
        stations: [
            { trackId: 1, stationType: 'depot' },
            { trackId: 1, stationType: 'station' },
            { trackId: 1, stationType: 'station' },
        ],
        lines: [{ gauge: 'g1000', vehicleCount: 3 }],
    });
    // 5*120k + 250k + 2*60k + 3*280k = 600k + 250k + 120k + 840k = 1,810,000
    assert.equal(annualOp, 1_810_000);

    const ctrl = finance.createController({ simulationActive: true, infiniteMoney: true });
    assert.equal(ctrl.hasSavedActivity(), false);
    assert.equal(ctrl.serializeForProject(), null);
    ctrl.setInfiniteMoney(false);

    const yr = ctrl.advanceOneYear({ annualOperatingCostEur: annualOp });
    assert.equal(Math.round(yr.operatingCostEur), annualOp);
    assert.equal(Math.round(ctrl.getState().operatingCostsEur), annualOp);
    // Initial 20M + 20M transfer - 1.81M op cost = 38.19M
    assert.equal(Math.round(ctrl.getState().cashEur), 38_190_000);

    ctrl.sellCityParcel({
        parcel_id: 777,
        parcel_number: '12/1',
        district: 'TEST',
        area_m2: 1000,
        is_city_owned: true,
        is_public: true,
        is_sellable: true,
        market_value_eur: 500_000,
    });
    const saved = ctrl.serializeForProject();
    assert.ok(saved);
    assert.equal(saved.soldParcels.length, 1);
    assert.equal(saved.soldParcels[0].parcelId, 777);

    const restored = finance.createController();
    restored.loadSnapshot(saved);
    assert.equal(restored.isParcelSold(777), true);
    assert.equal(Math.round(restored.getState().operatingCostsEur), annualOp);
});

test('the listed sums add up to the balance, also for a budget saved before loans were totalled', () => {
    const sums = s => s.cityTransfersEur + s.simEarningsEur + s.landSalesEur + s.borrowedEur
        - s.operatingCostsEur - s.debtServicePaidEur - s.expropriationSpendEur - s.buildSpendEur;
    const ctrl = finance.createController({ simulationActive: true, infiniteMoney: false });
    ctrl.takeLoan(50e6);
    ctrl.startExpropriation({ parcel_id: 1, market_value_eur: 5e6 });
    ctrl.setBuildSpend(12e6);
    ctrl.advanceOneYear({ annualFareEur: 3e6, annualOperatingCostEur: 1.5e6 });
    ctrl.repayLoan(10e6);
    assert.equal(ctrl.getState().borrowedEur, 50e6);
    assert.ok(Math.abs(sums(ctrl.getState()) - ctrl.getState().cashEur) < 1);

    const { borrowedEur, ...older } = ctrl.serialize();
    const reopened = finance.createController(older).getState();
    assert.ok(Math.abs(reopened.borrowedEur - borrowedEur) < 1);
});

test('an object made again keeps what was paid for it, and trains have a price', () => {
    const { ledger, built, cash, settle } = site();
    const free = { cost: 20e6 };
    ledger.setPaid(free, 0);
    built.push(free); settle();
    const again = { cost: 20e6 };
    ledger.carry(free, again);
    built.splice(0, 1, again); settle();
    assert.equal(cash(), 200);
    for (const gauge of ['g1000', 'g1435', 'monorail']) assert.ok(finance.VEHICLE_PRICE_EUR[gauge] > 1e6);
});

test('plots of a UGT plan are sold once, its charges received once, and both are saved with the project', () => {
    const plain = value => JSON.parse(JSON.stringify(value));
    const ctrl = finance.createController({ simulationActive: true, infiniteMoney: false });
    const plots = [{ key: 'a#0', areaM2: 500, priceEur: 300_000 }, { key: 'a#1', areaM2: 400, priceEur: 200_000 }, { key: 'a#2', areaM2: 9, priceEur: 0 }];
    assert.deepEqual(plain(ctrl.sellPlanPlots('plan', [plots[0]])), { ok: true, count: 1, totalEur: 300_000 });
    assert.deepEqual(plain(ctrl.sellPlanPlots('plan', plots)), { ok: true, count: 1, totalEur: 200_000 });
    assert.equal(ctrl.sellPlanPlots('plan', plots).ok, false);
    assert.equal(ctrl.collectPlanCharges('plan', 50_000), 50_000);
    assert.equal(ctrl.collectPlanCharges('plan', 50_000), 0);
    assert.equal(ctrl.collectPlanCharges('plan', 20_000), 0);
    assert.equal(ctrl.collectPlanCharges('plan', 70_000), 20_000);
    const { cashEur, landSalesEur, planChargesEur } = ctrl.getState();
    assert.deepEqual([cashEur, landSalesEur, planChargesEur], [20_570_000, 500_000, 70_000]);

    const saved = plain(ctrl.serializeForProject());
    const again = finance.createController(saved);
    assert.deepEqual(plain(again.getState().soldPlots), plain(ctrl.getState().soldPlots));
    assert.equal(again.collectPlanCharges('plan', 70_000), 0);
    const hostile = finance.createController({ ...saved, soldPlots: [null, { planCid: 1, key: 'x' }, { planCid: 'p', key: 'x', priceEur: '9' }], planCharges: 'no' });
    assert.deepEqual(plain(hostile.getState().soldPlots), [{ planCid: 'p', key: 'x', areaM2: 0, priceEur: 0, soldAtDay: 0 }]);
    assert.equal(ctrl.reset().soldPlots.length, 0);
});

test('streets and parks of a UGT plan are paid once, may overdraw the budget, and are saved apart from the charges', () => {
    const ctrl = finance.createController({ simulationActive: true, infiniteMoney: false });
    assert.equal(ctrl.collectPlanCharges('plan', 50_000), 50_000);
    assert.equal(ctrl.payPlanWorks('plan', 30_000_000), 30_000_000);
    assert.equal(ctrl.payPlanWorks('plan', 30_000_000), 0);
    const { cashEur, planWorksEur, planChargesEur } = ctrl.getState();
    assert.deepEqual([cashEur, planWorksEur, planChargesEur], [-9_950_000, 30_000_000, 50_000]);
    const again = finance.createController(JSON.parse(JSON.stringify(ctrl.serializeForProject())));
    assert.equal(again.getState().cashEur, -9_950_000);
    assert.equal(again.payPlanWorks('plan', 31_000_000), 1_000_000);
    assert.equal(again.collectPlanCharges('plan', 50_000), 0);
    assert.equal(again.payPlanPurchases('plan', 2_000_000), 2_000_000);
    assert.equal(again.payPlanPurchases('plan', 2_000_000), 0);
    assert.deepEqual([again.getState().cashEur, again.getState().planPurchasesEur], [-12_950_000, 2_000_000]);
    const bought = finance.createController(JSON.parse(JSON.stringify(again.serializeForProject())));
    assert.equal(bought.payPlanPurchases('plan', 2_000_000), 0);
    // Saved before the city paid for them: only the charges are on record.
    const older = finance.createController({ ...ctrl.serialize(), planWorksEur: undefined, planCharges: [{ planCid: 'plan', paidEur: 50_000 }] });
    assert.equal(older.payPlanWorks('plan', 5), 5);
});
