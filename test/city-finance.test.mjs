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

    const spent = ctrl.spendForBuild(12_000_000);
    assert.equal(spent.ok, true);
    assert.equal(ctrl.getState().cashEur, 8_000_000);

    ctrl.refundForRemoval(4_000_000);
    assert.equal(ctrl.getState().cashEur, 12_000_000);
});

test('city parcel sales, loans, sim earnings, annual 20M transfer, and 1-year expropriations update budget accurately', () => {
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

    // 2. Sim fare earnings credit budget
    ctrl.recordSimEarnings(250_000);
    assert.equal(ctrl.getState().cashEur, 21_450_000);
    assert.equal(ctrl.getState().simEarningsEur, 250_000);

    // 3. Municipal loan adds cash & respects debt limit
    const loan = ctrl.takeLoan(25_000_000);
    assert.equal(loan.ok, true);
    assert.equal(ctrl.getState().totalDebtEur, 25_000_000);
    assert.equal(ctrl.getState().cashEur, 46_450_000);
    assert.equal(ctrl.takeLoan(200_000_000).ok, false);

    // 4. Start 1-year expropriation on a private parcel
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
    assert.equal(ctrl.getState().cashEur, 45_850_000);

    // 5. Advance 1 full year: +20M city transfer, -annual loan payment, expropriation completes
    const yearRes = ctrl.advanceOneYear();
    assert.equal(Math.round(yearRes.transferEur), 20_000_000);
    assert.equal(yearRes.completedExpropriations.length, 1);
    assert.equal(ctrl.getParcelExpropriation(202).status, 'completed');
    assert.ok(ctrl.getState().totalDebtEur < 25_000_000);
    assert.equal(ctrl.getState().currentYear, 2);

    // 6. Early loan repayment reduces debt
    const repay = ctrl.repayLoan(10_000_000);
    assert.equal(repay.ok, true);
    assert.ok(ctrl.getState().totalDebtEur < 15_000_000);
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
