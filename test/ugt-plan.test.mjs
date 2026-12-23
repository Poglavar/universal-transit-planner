// A UGT plan run through time: what stands when, and what it adds to walking areas and to demand.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import * as turf from '@turf/turf';
import '../web/ugt-plan.js';

const { cidOf, load, cityPlots, timeline, chargesDue, worksDue, withLandToBuy, landDue, phase, reach, change, progress, reachedByAny } = globalThis.UgtPlan;
const CID = 'bafkreidtlz224gw5vcjptgk4txkb532fkfhwmj4nwweon2eiing26bn7hy';
const square = (x, y, size) => turf.polygon([[[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]]).geometry;
const effects = {
    planCid: CID, totals: { buildings: 3, months: 60 },
    buildings: [
        { key: 'a', geometry: square(0, 0, 1), people: 100, jobs: 10, startMonth: 6, endMonth: 18 },
        { key: 'b', geometry: square(2, 0, 1), people: 50, jobs: 5, startMonth: 30, endMonth: 60 },
        { key: 'c', geometry: square(9, 9, 1), people: null, jobs: null, startMonth: 0, endMonth: 12 },
    ],
    cleared: [{ key: '1', geometry: square(0, 0, 1), people: 8, jobs: 1, startMonth: 6 }],
};

test('a plan is named by its link or its id', () => {
    assert.equal(cidOf(`https://urbangametheory.xyz/plans/${CID}?when=2030-01`), CID);
    assert.equal(cidOf(` ${CID} `), CID);
    assert.equal(cidOf('https://urbangametheory.xyz/'), null);
    assert.equal(cidOf(undefined), null);
});

test('loading tells a missing plan from a failed answer and refuses another plan\'s effects', async () => {
    const asked = [];
    const answer = (status, body) => async url => { asked.push(url); return { status, ok: status < 400, json: async () => body }; };
    assert.deepEqual(await load('https://api.test/', CID, answer(200, effects)), { effects });
    assert.equal(asked[0], `https://api.test/plans/${CID}/effects`);
    assert.deepEqual(await load('https://api.test/', CID, answer(404)), { error: 'missing' });
    assert.deepEqual(await load('https://api.test/', CID, answer(503)), { error: 'unavailable' });
    assert.deepEqual(await load('https://api.test/', CID, answer(200, { ...effects, planCid: 'other' })), { error: 'unavailable' });
});

test('people arrive when a building is finished; those in cleared ones leave when work starts', () => {
    assert.deepEqual([0, 6, 17.9, 18].map(month => phase(effects.buildings[0], month)), ['planned', 'construction', 'construction', 'standing']);
    assert.deepEqual(change(effects, 5), { people: 0, jobs: 0 });
    assert.deepEqual(change(effects, 6), { people: -8, jobs: -1 });
    assert.deepEqual(change(effects, 18), { people: 92, jobs: 9 });
    assert.deepEqual(change(effects, 60), { people: 142, jobs: 14 });
    const twoYears = progress(effects, 730);
    assert.deepEqual([twoYears.standing, twoYears.construction, twoYears.planned, twoYears.yearsLeft], [2, 0, 1, 3]);
});

test('a station gains only what its walking area reaches, and the project counts each building once', () => {
    const near = square(0.5, 0.5, 1), wide = square(-1, -1, 5);
    assert.deepEqual(reach(effects, near, turf).buildings.map(item => item.key), ['a']);
    assert.deepEqual(change(reach(effects, near, turf), 60), { people: 92, jobs: 9 });
    assert.deepEqual(reachedByAny(effects, [near, wide], 60, turf), { people: 142, jobs: 14 });
    assert.deepEqual(change(reach(effects, null, turf), 60), { people: 0, jobs: 0 });
});

test('the plan\'s residents and jobs travel like today\'s', async () => {
    const source = await readFile(new URL('../web/passenger-demand.js', import.meta.url), 'utf8');
    const { dailyDepartures } = vm.runInNewContext(`${source};PassengerDemand`);
    const today = dailyDepartures({ catchmentPopulation: 1000, catchmentJobs: 200 });
    assert.equal(dailyDepartures({ catchmentPopulation: 600, catchmentJobs: 150, plannedPopulation: 400, plannedJobs: 50 }), today);
    assert.equal(dailyDepartures({ catchmentPopulation: 5, catchmentJobs: 0, plannedPopulation: -9 }), 0);
});

const plot = (key, geometry, land) => ({ key, geometry, areaM2: Math.round(turf.area(turf.feature(geometry))), land });
const landPlan = {
    ...effects,
    plots: [
        plot('city', square(0, 0, 1), { cityShare: 1, todayEur: 100, planEur: 300, chargeEur: 20 }),
        plot('half', square(2, 0, 1), { cityShare: 0.5, todayEur: 100, planEur: 400, chargeEur: 30 }),
        plot('private', square(9, 9, 1), { cityShare: 0, todayEur: 100, planEur: 500, chargeEur: 7 }),
        plot('empty', square(5, 5, 1), { cityShare: 1, todayEur: 100, planEur: null, chargeEur: 0 }),
    ],
    buildings: [
        { ...effects.buildings[0], plotKey: 'city' }, { ...effects.buildings[1], plotKey: 'half' }, { ...effects.buildings[2], plotKey: 'private' },
    ],
    cleared: [{ ...effects.cleared[0], plotKeys: ['city'] }],
};

test('the city sells only its own part of a plot, less what it sold there before', () => {
    const prices = sold => cityPlots(landPlan, sold, turf).map(({ key, todayEur, priceEur }) => [key, todayEur, priceEur]);
    assert.deepEqual(prices([]), [['city', 100, 300], ['half', 50, 200]]);
    assert.deepEqual(prices([{ geometry: square(-1, -1, 3) }, { geometry: null }]), [['half', 50, 200]]);
});

test('nothing is built or cleared on a city plot before it is sold; other owners build by themselves', () => {
    const plots = cityPlots(landPlan, [], turf);
    const unsold = timeline(landPlan, plots, new Map());
    assert.deepEqual(change(unsold, 1000), { people: 0, jobs: 0 });
    assert.deepEqual([progress(unsold, 36500).standing, progress(unsold, 36500).yearsLeft], [1, 0]);
    const sold = timeline(landPlan, plots, new Map([['city', 24], ['half', 1]]));
    assert.deepEqual(sold.buildings.map(({ startMonth, endMonth }) => [startMonth, endMonth]), [[24, 36], [30, 60], [0, 12]]);
    assert.equal(sold.cleared[0].startMonth, 24);
    assert.deepEqual(timeline(effects, [], new Map()).buildings, effects.buildings);
});

test('a plot owes its development charge when building starts', () => {
    const sold = timeline(landPlan, cityPlots(landPlan, [], turf), new Map([['city', 24]]));
    assert.deepEqual([0, 23, 24, 900].map(month => chargesDue(sold, month)), [7, 7, 27, 27]);
});

test('the city pays for streets and parks when work starts, and not before the first building', () => {
    const publicLand = [{ startMonth: 2, costEur: 100 }, { startMonth: 40, costEur: 10 }, { startMonth: 0, costEur: null }];
    const cityOnly = { ...landPlan, publicLand, buildings: landPlan.buildings.slice(0, 2) };
    const plots = cityPlots(cityOnly, [], turf);
    const due = (sold, months) => months.map(month => worksDue(timeline(cityOnly, plots, new Map(sold)), month));
    assert.deepEqual(due([], [0, 1000]), [0, 0]);
    assert.deepEqual(due([['city', 24]], [23, 24, 39, 40]), [0, 100, 100, 110]);
    assert.equal(worksDue(timeline({ ...landPlan, publicLand }, plots, new Map()), 2), 100);
    assert.equal(worksDue(timeline({ ...cityOnly, buildings: [] }, [], new Map()), 2), 100);
    assert.equal(worksDue(timeline(effects, [], new Map()), 900), 0);
});

test('the city buys the private land under streets and parks when work starts, once', () => {
    const publicLand = [{ geometry: square(0, 0, 1), startMonth: 2, landEur: 1000 }, { geometry: square(3, 0, 1), startMonth: 40, landEur: 0 },
        { geometry: square(6, 0, 1), startMonth: 0, landEur: null }];
    const due = (sold, taken, month) => landDue(timeline(withLandToBuy({ ...effects, publicLand }, sold, taken, turf), [], new Map()), month);
    assert.deepEqual([1, 2, 900].map(month => due([], [], month)), [0, 1000, 1000]);
    // Half of an expropriated parcel lies under the park: half of its price is already paid.
    const half = { geometry: turf.polygon([[[0.5, 0], [1.5, 0], [1.5, 1], [0.5, 1], [0.5, 0]]]).geometry };
    assert.ok(Math.abs(due([], [{ ...half, costEur: 800 }], 900) - 600) <= 1);
    assert.equal(due([], [{ geometry: square(0, 0, 1), costEur: 5000 }, { geometry: null, costEur: 9 }], 900), 0);
    // A city parcel sold there before is bought back at the price it fetched.
    assert.equal(due([{ geometry: square(3, 0, 1), marketValueEur: 70 }], [], 900), 1070);
    assert.equal(landDue(timeline(withLandToBuy(effects, [], [], turf), [], new Map()), 900), 0);
});
