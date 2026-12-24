import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const read = name => readFile(new URL(`../web/${name}`, import.meta.url), 'utf8');
const page = vm.createContext({});
page.window = page;
page.__TRANSIT_CITY_CONFIG__ = JSON.parse(await readFile(new URL('../config/cities/zagreb.json', import.meta.url), 'utf8'));
vm.runInContext(await read('game-params.js'), page);
vm.runInContext(await read('city-finance.js'), page);
const finance = page.__cityFinance;
const PARAMS = page.__gameParams;

test('money is without limit until a budget is started', () => {
    const ctrl = finance.createController();
    assert.equal(ctrl.getState().infiniteMoney, true);
    assert.equal(ctrl.getState().budgetConstrained, false);
    assert.equal(ctrl.canAfford(500_000_000).ok, true);

    ctrl.start();
    assert.equal(ctrl.getState().cashEur, 20_000_000);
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

// A running game with a real budget.
const game = (saved = {}) => finance.createController({ version: 3, infiniteMoney: false, ...saved });
const parcelOf = (id, more = {}) => ({ parcel_id: id, parcel_number: `${id}/1`, district: 'CENTAR', area_m2: 500, is_sellable: true, ...more });

function site() {
    const ledger = finance.createBuildLedger();
    const ctrl = game({ openingEur: 200e6 });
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
    const { ledger, built, cash, settle } = site();
    const track = { cost: 40e6 };
    ledger.setPaid(track, 0);
    built.push(track); settle();
    assert.equal(cash(), 200);
    track.cost = 60e6; settle();
    assert.equal(cash(), 180);
    built.pop(); settle();
    assert.equal(cash(), 200);
});

test('a plan costs nothing until the day it is built', () => {
    let today = 0, planning = true;
    const ledger = finance.createBuildLedger({ today: () => today, bornPlanned: () => planning });
    const settle = (...objects) => ledger.settle(objects, { charge: true });
    const track = { cost: 30e6, lengthKm: 3 };
    assert.equal(settle(track), 0);
    ledger.setPaid(track); // unit prices changed while it was a plan
    const [first, rest] = [{ cost: 10e6, lengthKm: 1 }, { cost: 20e6, lengthKm: 2 }];
    ledger.split(track, [first, rest]);
    today = 400; planning = false;
    ledger.setDay(first, today);
    assert.deepEqual([first, rest].map(ledger.isBuilt), [true, false]);
    assert.equal(ledger.dayOf(first), 400);
    assert.equal(settle(first, rest), 10e6);
    ledger.setDay(rest, 900, 400); // work on it goes on until day 900
    assert.deepEqual([ledger.isOrdered(rest), ledger.isBuilt(rest), settle(first, rest)], [true, false, 30e6]);
    const [near, far] = [{ cost: 12e6, lengthKm: 1 }, { cost: 8e6, lengthKm: 1 }];
    ledger.split(rest, [near, far]);
    today = 900;
    assert.deepEqual([near, far].map(part => [ledger.startOf(part), ledger.dayOf(part), ledger.isBuilt(part)]), [[400, 900, true], [400, 900, true]]);
    ledger.plan(rest);
    ledger.plan(first); // a new game
    assert.equal(settle(first, rest), 0);
    assert.equal(settle({ cost: 1e6 }), 1e6);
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
    const ctrl = game({ openingEur: 0 });
    ctrl.advance(365, () => ({ annualOperatingCostEur: 51e6 }));
    assert.equal(ctrl.getState().cashEur, -31e6);
    assert.equal(ctrl.canAfford(1).ok, false);
    assert.equal(ctrl.repayLoan(10e6).ok, false);
    ctrl.takeLoan(40e6);
    assert.equal(ctrl.canAfford(5e6).ok, true);
});

test('a game comes out the same however fast its calendar runs', () => {
    const play = steps => {
        const ctrl = game();
        ctrl.takeLoan(33e6);
        // Riders grow with the months, as when a neighbourhood fills up.
        const monthly = day => ({ annualFareEur: 1e6 + day * 1234.5, annualOperatingCostEur: 777_777, residents: day, jobs: 3, ridersPerDay: 9,
            bills: [{ type: 'works', plan: 'p', items: day > 200 ? [{ key: 'road', eur: 4e6 }] : [] },
                { type: 'charge', plan: 'p', items: Array.from({ length: Math.floor(day / 90) }, (_, index) => ({ key: `plot ${index}`, eur: 1000 * index })) }] });
        for (const days of steps) ctrl.advance(days, monthly);
        return plain(ctrl.serialize());
    };
    const slow = play(Array(7300).fill(0.5));
    assert.deepEqual(play([3650]), slow);
    assert.deepEqual(play(Array(50).fill(73)), slow);
    assert.equal(slow.months.length, 120);
    assert.ok(slow.entries.every(entry => Number.isInteger(entry.eur)) && slow.months.flat().every(Number.isInteger));
});

test('no money moves with infinite money, and such a game is not ranked', () => {
    const ctrl = game();
    ctrl.takeLoan(1e6);
    const { cashEur } = ctrl.stop();
    const owing = (...keys) => () => ({ annualFareEur: 7.3e6, annualOperatingCostEur: 90e6, residents: 500, bills: [{ type: 'works', plan: 'p', items: keys.map(key => ({ key, eur: 8e6 })) }] });
    ctrl.advance(366, owing('road'));
    assert.equal(ctrl.getState().cashEur, cashEur);
    assert.equal(ctrl.getState().currentYear, 2);
    assert.equal(ctrl.getState().months.at(-1)[4], 500);
    assert.equal(ctrl.getState().standard, false);
    assert.equal(ctrl.getState().planWorksEur, 0);
});

test('a game starts on its first day with its opening budget, whatever came before', () => {
    const ctrl = finance.createController();
    ctrl.setParam('landPrice', 300);
    ctrl.advance(800, () => ({ bills: [{ type: 'works', plan: 'p', items: [{ key: 'road', eur: 8e6 }] }] }));
    const begins = () => {
        const { simDaysElapsed, cashEur, entries, standard } = ctrl.start();
        return [simDaysElapsed, cashEur, entries.length, standard];
    };
    assert.deepEqual(begins(), [0, 20e6, 0, false]);
    ctrl.setParam('landPrice', 100);
    ctrl.advance(400);
    ctrl.takeLoan(1e6);
    assert.deepEqual(begins(), [0, 20e6, 0, true], 'and again');
});

test('a saved game is read field by field, whatever it contains', () => {
    const hostile = '"><img src=x onerror=alert(1)>';
    const state = plain(finance.createController({
        version: 3, infiniteMoney: false, day: 1e9, openingEur: 'lots', extra: hostile, params: { fareEur: 99, landPrice: hostile, [hostile]: 1 },
        months: [[1, 2, 3, -4, hostile], hostile], loans: [{ remainingEur: 'NaN' }, null, { remainingEur: 5e6, rate: 0.04, monthlyEur: 37e3 }],
        entries: [{ type: hostile, eur: 9e9 }, { type: 'parcel', eur: 5e5, parcelId: hostile }, { type: 'works', plan: 'p', eur: 9e9 }, { type: 'parcel', eur: -5, parcelId: 1 },
            { type: 'parcel', day: 3, eur: 5e5, parcelId: 7, parcelNumber: {}, geometry: { type: 'Polygon', coordinates: 'no' } }, { type: 'param', key: hostile, from: 1, value: 2 }],
    }).serialize());
    assert.equal(JSON.stringify(state).includes('<img'), false);
    assert.deepEqual(state.params, { fareEur: 3 });
    assert.deepEqual(state.months, [[1, 2, 3, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0]]);
    assert.ok(state.day < 92);
    assert.deepEqual(state.entries, [{ day: 3, type: 'parcel', eur: 5e5, parcelId: 7, parcelNumber: null, district: null, areaM2: 0, geometry: null }]);
    assert.deepEqual(state.loans, [{ remainingEur: 5e6, rate: 0.04, monthlyEur: 37e3 }]);
    assert.deepEqual(plain(finance.createController(state).serialize()), state);
});

test('parcels are sold once, borrowing has a limit, and an expropriation takes a year and a half', () => {
    const ctrl = game();
    assert.equal(ctrl.sellCityParcel(parcelOf(101), 1.2e6).ok, true);
    assert.equal(ctrl.sellCityParcel(parcelOf(101), 1.2e6).reason, 'already-sold');
    assert.equal(ctrl.sellCityParcel(parcelOf(102, { is_sellable: false }), 1e6).reason, 'not-sellable');
    assert.equal(ctrl.sellCityParcel(parcelOf(103), null).reason, 'no-valuation');
    assert.equal(ctrl.takeLoan(25e6).ok, true);
    assert.equal(ctrl.takeLoan(200e6).reason, 'debt-limit');
    assert.equal(ctrl.startExpropriation(parcelOf(202), 600_000).ok, true);
    assert.equal(ctrl.startExpropriation(parcelOf(203), 900e6).reason, 'insufficient-cash');
    assert.equal(ctrl.startExpropriation(parcelOf(204, { is_public: true }), 1).reason, 'already-public');
    assert.equal(ctrl.getState().cashEur, 20e6 + 1.2e6 + 25e6 - 600_000);

    assert.equal(ctrl.advance(500).completedExpropriations.length, 0);
    assert.equal(ctrl.getParcelExpropriation(202).status, 'pending');
    assert.equal(ctrl.advance(70).completedExpropriations.length, 1);
    assert.equal(ctrl.getParcelExpropriation(202).status, 'completed');
    assert.equal(ctrl.advance(400).completedExpropriations.length, 0);
});

test('a loan is cleared by its last instalment, interest first', () => {
    const ctrl = game({ params: { transferEur: 0 }, openingEur: 100e6 });
    ctrl.takeLoan(12e6);
    const { annualDebtServiceEur } = ctrl.getState();
    assert.ok(Math.abs(annualDebtServiceEur - 1_065_151) < 100, String(annualDebtServiceEur)); // 4 % over 15 years, paid monthly
    ctrl.advance(365 * 14.9);
    assert.ok(ctrl.getState().totalDebtEur > 0);
    ctrl.advance(60);
    assert.equal(ctrl.getState().totalDebtEur, 0);
    assert.ok(Math.abs(ctrl.getState().debtServicePaidEur - annualDebtServiceEur * 15) < 200);
});

test('running costs follow what is built', () => {
    assert.equal(finance.computeAnnualOperatingCostEur({
        tracks: [{ id: 1, gauge: 'g1000', lengthKm: 5 }],
        stations: [{ trackId: 1, stationType: 'depot' }, { trackId: 1, stationType: 'station' }, { trackId: 1, stationType: 'station' }],
        lines: [{ trainHours: 54, placeKm: 300_000 }],
    }), 5 * 120_000 + 250_000 + 2 * 60_000 + 365 * (54 * 39 + 300_000 * 0.011));
});

test('trams cost what ZET\'s cost', () => {
    // 2024: 41.95 million km at 15.99 km/h, 5,226 million place-km, EUR 183.5 million without depreciation. The tracks, stops
    // and depots of the trams are a part of it.
    const vehicles = finance.computeAnnualOperatingCostEur({ lines: [{ trainHours: 41.95e6 / 15.99 / 365, placeKm: 5226e6 / 365 }] });
    assert.ok(vehicles > 0.8 * 183.5e6 && vehicles < 0.95 * 183.5e6, String(vehicles));
});

const listed = s => s.cityTransfersEur + s.simEarningsEur + s.landSalesEur + s.planChargesEur + s.borrowedEur
    - s.planWorksEur - s.planPurchasesEur - s.operatingCostsEur - s.debtServicePaidEur - s.expropriationSpendEur - s.buildSpendEur;

test('the balance is the sum of the list, also after saving', () => {
    const ctrl = game();
    ctrl.takeLoan(50e6);
    ctrl.startExpropriation(parcelOf(1), 5e6);
    ctrl.setBuildSpend(12e6);
    ctrl.advance(365, () => ({ annualFareEur: 3e6, annualOperatingCostEur: 1.5e6 }));
    ctrl.repayLoan(10e6);
    ctrl.setBuildSpend(9e6); // something removed later
    const state = ctrl.getState();
    assert.equal(listed(state), state.cashEur);
    const saved = plain(ctrl.serialize());
    assert.equal(saved.openingEur + saved.entries.reduce((sum, { eur }) => sum + eur, 0) + saved.months.reduce((sum, [f, t, r, d]) => sum + f + t - r - d, 0), state.cashEur);
    assert.equal(finance.createController(saved).getState().cashEur, state.cashEur);
});

test('a budget saved by planner 1.9.0 opens with the same balance, sales and loans', () => {
    const older = { version: 2, infiniteMoney: false, cashEur: 20e6 + 5e6 + 10e6 + 1e6 - 2e6 - 3e6 - 4e6 + 30e6, simDaysElapsed: 200, simEarningsEur: 5e6, cityTransfersEur: 30e6,
        landSalesEur: 1e6, operatingCostsEur: 2e6, debtServicePaidEur: 3e6, buildSpendEur: 4e6, expropriationSpendEur: 0,
        loans: [{ remainingEur: 28e6, annualPaymentEur: 2.7e6, interestRate: 0.04 }], soldParcels: [{ parcelId: 5, marketValueEur: 1e6, soldAtDay: 90 }] };
    for (const saved of [older, { ...older, borrowedEur: 30e6 }]) {
        const state = finance.createController(saved).getState();
        assert.equal(state.cashEur, older.cashEur);
        assert.deepEqual([state.borrowedEur, state.totalDebtEur, state.soldParcels[0].soldAtDay], [30e6, 28e6, 90]);
        assert.equal(Math.round(state.simDaysElapsed), 200);
        assert.equal(listed(state), state.cashEur);
    }
});

test('only a game at standard settings from its first day counts as standard', () => {
    const ctrl = game();
    ctrl.setParam('fareEur', 2);
    assert.equal(ctrl.getState().standard, false);
    ctrl.setParam('fareEur', 0.2); // tried out before anything happened
    assert.equal(ctrl.getState().standard, true);
    assert.equal(ctrl.setParam('openingEur', 50e6), true);
    assert.equal(ctrl.getState().cashEur, 50e6);
    ctrl.setParam('openingEur', 20e6);
    ctrl.takeLoan(1e6);
    ctrl.setParam('landPrice', 300);
    ctrl.setParam('landPrice', 100); // back within the month
    assert.equal(ctrl.getState().standard, true);
    ctrl.setParam('landPrice', 300);
    ctrl.advance(40);
    ctrl.setParam('landPrice', 100);
    assert.equal(ctrl.getState().standard, false);
    assert.equal(finance.createController(plain(ctrl.serialize())).getState().standard, false);
    assert.equal(ctrl.start().standard, true);
});

test('nothing is recorded later than the day it happens', () => {
    const ctrl = game();
    for (let step = 0; step < 200; step += 1) {
        ctrl.advance(0.0137);
        ctrl.sellCityParcel(parcelOf(step), 1000);
        const { entries, simDaysElapsed } = ctrl.getState();
        assert.ok(entries.at(-1).day <= simDaysElapsed);
    }
    for (let day = 0; day < 40; day += 0.001) assert.equal(finance.keptDay(finance.keptDay(day)), finance.keptDay(day)); // saved and opened again
});

test('every setting has a slider that can hold its standard value', () => {
    for (const { key, value, min, max } of PARAMS.LIST) {
        assert.ok(min <= value && value <= max, key);
        assert.equal(PARAMS.clamp(key, value), value, key);
    }
    assert.deepEqual(plain(PARAMS.changed({ fareEur: 0.2, loanRate: 4.6, landPrice: 1e9 })), { loanRate: 4.5, landPrice: 300 });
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
    for (const gauge of ['g1000', 'g1435', 'monorail']) assert.ok(finance.COSTS.trainEur[gauge] > 1e6);
});

test('plots of a UGT plan are sold once and its bills move once, also over a save', () => {
    const ctrl = game();
    const plots = [{ key: 'a#0', areaM2: 500, priceEur: 300_000 }, { key: 'a#1', areaM2: 400, priceEur: 200_000 }, { key: 'a#2', areaM2: 9, priceEur: 0 }];
    assert.deepEqual(plain(ctrl.sellPlanPlots('plan', [plots[0]])), { ok: true, count: 1, totalEur: 300_000 });
    assert.deepEqual(plain(ctrl.sellPlanPlots('plan', plots)), { ok: true, count: 1, totalEur: 200_000 });
    assert.equal(ctrl.sellPlanPlots('plan', plots).ok, false);
    assert.equal(ctrl.sellPlanPlots('other', plots).count, 2);
    const items = prices => Object.entries(prices).map(([key, eur]) => ({ key, eur }));
    const month = (target, charge, works, purchase) => target.advance(30.5, () => ({ bills: [{ type: 'charge', plan: 'plan', items: items(charge) },
        { type: 'works', plan: 'plan', items: items(works) }, { type: 'purchase', plan: 'plan', items: items(purchase) }] }));
    month(ctrl, { a: 50_000 }, { road: 40e6 }, {});
    month(ctrl, { a: 90_000 }, { road: 80e6 }, { road: 2e6 }); // dearer now, but settled at that month's price
    const again = finance.createController(plain(ctrl.serialize()));
    month(again, { a: 90_000, b: 20_000 }, { road: 80e6, park: 1e6 }, { road: 2e6 });
    const { planChargesEur, planWorksEur, planPurchasesEur, planCharges, soldPlots, cashEur } = again.getState();
    assert.deepEqual([planChargesEur, planWorksEur, planPurchasesEur], [70_000, 41e6, 2e6]);
    assert.deepEqual([planCharges.length, planCharges[0].planCid, planCharges[0].paidEur, planCharges[0].worksEur, planCharges[0].purchaseEur], [1, 'plan', 70_000, 41e6, 2e6]);
    assert.deepEqual([...planCharges[0].settled.works], ['road', 'park']);
    assert.equal(soldPlots.length, 4);
    assert.ok(cashEur < 0); // streets may overdraw the budget
});

test('what is built remembers its day through a split, an undo and a new price', () => {
    let today = 40;
    const ledger = finance.createBuildLedger({ today: () => today, priceOf: object => object.cost * 1.5 });
    const track = { cost: 10e6, lengthKm: 2 };
    assert.equal(ledger.settle([track], { charge: true }), 15e6);
    today = 900;
    const halves = [{ cost: 5e6, lengthKm: 1 }, { cost: 5e6, lengthKm: 1 }], late = { cost: 1e6 }, again = { cost: 5e6 };
    ledger.split(track, halves);
    ledger.carry(halves[0], again);
    ledger.settle([again, halves[1], late], { charge: true });
    assert.deepEqual([again, halves[1], late].map(ledger.dayOf), [40, 40, 900]);
});
