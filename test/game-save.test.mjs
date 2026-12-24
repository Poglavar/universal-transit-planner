// The game a project is saved with: read whatever is in the file, and played back to the same figures.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const page = vm.createContext({});
page.window = page;
page.__TRANSIT_CITY_CONFIG__ = JSON.parse(await readFile(new URL('../config/cities/zagreb.json', import.meta.url), 'utf8'));
for (const name of ['game-params.js', 'city-finance.js', 'game-save.js']) vm.runInContext(await readFile(new URL(`../web/${name}`, import.meta.url), 'utf8'), page);
const { __gameSave: saves, __cityFinance: finance } = page;
const plain = value => JSON.parse(JSON.stringify(value));
const cidOf = text => (/^baf\w+$/.test(text) ? text : null);

test('the balance at any day is the one the game had then', () => {
    const ctrl = finance.createController({ version: 3, infiniteMoney: false });
    const seen = [];
    const monthly = day => ({ annualFareEur: day * 1000, annualOperatingCostEur: 2e6, residents: Math.round(day), jobs: 7, ridersPerDay: 5 });
    for (let step = 0; step < 60; step += 1) {
        ctrl.advance(23, monthly);
        if (step === 5) ctrl.takeLoan(30e6);
        if (step === 9) ctrl.sellPlanPlots('p', [{ key: 'a', areaM2: 1, priceEur: 5e6 }]);
        const { simDaysElapsed, cashEur, months } = ctrl.getState();
        seen.push([simDaysElapsed, cashEur, months.at(-1)?.[4] ?? 0]);
    }
    const saved = plain(ctrl.serialize());
    for (const [day, cashEur, residents] of seen) {
        const then = saves.figuresAt(saved, day + 0.001);
        assert.deepEqual([then.cashEur, then.residents], [cashEur, residents], `day ${day}`);
    }
    assert.equal(saves.figuresAt(saved, 0).cashEur, 20e6);
    assert.deepEqual(plain(saves.figuresAt(ctrl.getState(), 700)), plain(saves.figuresAt(saved, 700)));
    assert.deepEqual(plain(saves.events(saved).map(({ type }) => type)), ['loan', 'plot']);
});

test('a saved game is read whatever is in it', () => {
    const hostile = '<img src=x>';
    const { plans, built } = plain(saves.read({ game: { version: 3, built: { tracks: [{ paidEur: hostile, day: -4 }, null, hostile, { paidEur: 1, day: 700, from: 40 }, { day: 5, from: 90 }], stations: hostile, trains: [{ paidEur: 5, days: [3, hostile], ordered: 1 }] },
        plans: [{ cid: 'baf1', startDay: 12, land: { plots: {} } }, { cid: 'baf1' }, { cid: hostile }, null] } }, cidOf));
    assert.deepEqual(built, { tracks: [{ paidEur: 0, day: 0, from: 0 }, null, { paidEur: 0, day: 0, from: 0 }, { paidEur: 1, day: 700, from: 40 }, { paidEur: 0, day: 5, from: 5 }],
        stations: [], transferLinks: [], trains: [{ paidEur: 5, days: [3, 0], ordered: 1 }] });
    assert.deepEqual(plans, [{ cid: 'baf1', startDay: 12, land: { plots: {} } }]);
    assert.equal(saves.read({}, cidOf), null);
    assert.equal(saves.read({ game: 5, finance: 'x' }, cidOf), null);
});

test('a budget from planner 1.9.0 keeps what was paid for each object', () => {
    const game = plain(saves.read({ finance: { version: 2, infiniteMoney: false, cashEur: 5, builtPaid: { tracks: [10], stations: [2, 3], trains: [7] } } }, cidOf));
    assert.deepEqual(game.built, { tracks: [{ paidEur: 10, day: 0, from: 0 }], stations: [{ paidEur: 2, day: 0, from: 0 }, { paidEur: 3, day: 0, from: 0 }], transferLinks: [], trains: [{ paidEur: 7, days: [], ordered: 0 }] });
    assert.equal(game.cashEur, 5);
});
