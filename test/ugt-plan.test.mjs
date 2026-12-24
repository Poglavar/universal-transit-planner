// A UGT plan run through time: what stands when, and what it adds to walking areas and to demand.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import * as turf from '@turf/turf';
import '../web/ugt-plan.js';

const { cidOf, load, published, sizes, choices, cityPlots, timeline, bills, withPurchases, overlap, phase, reach, change, progress, reachedByAny } = globalThis.UgtPlan;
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

test('people ride only as far as the lines take them', async () => {
    const source = await readFile(new URL('../web/passenger-demand.js', import.meta.url), 'utf8');
    const { dailyDepartures, dailyRiders, joinedStations } = vm.runInNewContext(`${source};PassengerDemand`);
    const line = metres => metres.map(at => ({ at, catchmentPopulation: 9000, catchmentJobs: 3000 }));
    const share = (stations, links = []) => {
        const joined = joinedStations(Array.isArray(stations[0]) ? stations : [stations], links), all = [...joined.keys()];
        const total = give => all.reduce((sum, station) => sum + give(station), 0);
        return total(station => dailyRiders(station, joined.get(station), (a, b) => Math.abs(a.at - b.at))) / total(dailyDepartures);
    };
    const long = line([0, 700, 1400, 2100, 2800, 3500, 4200, 4900, 5600, 6300]);
    assert.ok(share(long) > 0.75 && share(long) < 0.95, `a whole line carries most: ${share(long)}`);
    assert.ok(share(long.slice(0, 2)) < 0.2, `two stops within a walk carry few: ${share(long.slice(0, 2))}`);
    assert.ok(share(long.slice(0, 5)) < share(long), 'every section makes the rest worth more');
    const [north, south] = [long.slice(0, 5), long.slice(5)];
    assert.ok(share([north, south], [[north[4], south[0]]]) > share([north, south]), 'a transfer joins two lines');
    assert.equal(joinedStations([north], [[north[0], south[0]]]).has(south[0]), false, 'a link to a station without trains joins nothing');
    assert.equal(share(line([0])), 0);
});

const plot = (key, geometry, land) => ({ key, geometry, areaM2: Math.round(turf.area(turf.feature(geometry))), land });
// The sum of one kind of bill due by a month.
const due = (type, plan, month) => bills({ publicLand: [], plots: [], ...plan }, 'plan', month).find(bill => bill.type === type).items.reduce((sum, { eur }) => sum + eur, 0);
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
    assert.deepEqual([0, 23, 24, 900].map(month => due('charge', sold, month)), [7, 7, 27, 27]);
});

test('the city pays for streets and parks when work starts, and not before the first building', () => {
    const publicLand = [{ key: 'road', startMonth: 2, costEur: 100 }, { key: 'park', startMonth: 40, costEur: 10 }, { key: 'lake', startMonth: 0, costEur: null }];
    const cityOnly = { ...landPlan, publicLand, buildings: landPlan.buildings.slice(0, 2) };
    const plots = cityPlots(cityOnly, [], turf);
    const owed = (sold, months) => months.map(month => due('works', timeline(cityOnly, plots, new Map(sold)), month));
    assert.deepEqual(owed([], [0, 1000]), [0, 0]);
    assert.deepEqual(owed([['city', 24]], [23, 24, 39, 40]), [0, 100, 100, 110]);
    assert.equal(due('works', timeline({ ...landPlan, publicLand }, plots, new Map()), 2), 100);
    assert.equal(due('works', timeline({ ...cityOnly, buildings: [] }, [], new Map()), 2), 100);
    assert.equal(due('works', timeline(effects, [], new Map()), 900), 0);
});

test('the city buys the private land and buildings under streets and parks when work starts', () => {
    const publicLand = [{ key: 'a', geometry: square(0, 0, 1), startMonth: 2, purchases: [{ parcelId: 1, landEur: 1000, buildingsEur: 500 }, { parcelId: 2, landEur: 0, buildingsEur: 30 }] },
        { geometry: square(3, 0, 1), startMonth: 40, purchases: [] }, { geometry: square(6, 0, 1), startMonth: 0, purchases: null }];
    const owed = (sold, taken, month) => due('purchase', timeline(withPurchases({ ...effects, publicLand }, sold, taken, turf), [], new Map()), month);
    assert.deepEqual([1, 2, 900].map(month => owed([], [], month)), [0, 1530, 1530]);
    assert.equal(owed([], [{ parcelId: 1, costEur: 9999 }, { parcelId: 77 }], 900), 30);
    // Half of a city parcel sold there before is bought back at half the price it fetched.
    const half = turf.polygon([[[3.5, 0], [4.5, 0], [4.5, 1], [3.5, 1], [3.5, 0]]]).geometry;
    assert.equal(owed([{ geometry: half, marketValueEur: 80 }, { geometry: null, marketValueEur: 9 }], [], 900), 1570);
    assert.equal(due('purchase', timeline(withPurchases(effects, [], [], turf), [], new Map()), 900), 0);
});

test('two plans on the same land are told apart from neighbours', () => {
    const at = x => ({ plots: [{ geometry: square(x, 0, 0.001) }], publicLand: [], buildings: [] });
    assert.equal(overlap(at(0), at(0.0005), turf), true);
    assert.equal(overlap(at(0), at(0.001), turf), false);
    assert.equal(overlap(at(0), at(3), turf), false);
});

test('published plans are read page by page, the latest of each name', async () => {
    const plan = (cid, title, at) => ({ cid, title, content: { view: { at } } });
    const pages = {
        0: { plans: [plan('new', 'Borovje', '45.79,16.01,17'), plan('x', 'No place', undefined)], nextOffset: 50 },
        50: { plans: [plan('old', 'Borovje', '45.7,16,17'), plan('t', 'Travno', '45.77,15.99,17')], nextOffset: null },
    };
    const asked = [];
    const plans = await published('https://ugt.test/', 'zagreb', async url => {
        const query = new URL(url).searchParams;
        asked.push(`${query.get('city')} ${query.get('offset')}`);
        return { ok: true, json: async () => pages[query.get('offset')] };
    });
    assert.deepEqual(asked, ['zagreb 0', 'zagreb 50']);
    assert.deepEqual(plans, [{ cid: 'new', title: 'Borovje', at: [45.79, 16.01] }, { cid: 't', title: 'Travno', at: [45.77, 15.99] }]);
    await assert.rejects(published('https://ugt.test/', 'zagreb', async () => ({ ok: false, status: 503 })));
});

test('plans in view or close by are offered nearest first, and a search finds the rest', () => {
    const plans = [
        { cid: 'far', title: 'Čička Poljana', at: [45.6, 16.2] },
        { cid: 'near', title: 'Borovje – jug', at: [45.801, 16] },
        { cid: 'nearer', title: 'Trnje', at: [45.8, 16] },
    ];
    const offered = options => choices(plans, { centre: { lat: 45.8, lng: 16 }, inView: () => false, ...options }).map(plan => plan.cid);
    assert.deepEqual(offered({}), ['nearer', 'near']);
    assert.deepEqual(offered({ inView: () => true }), ['nearer', 'near', 'far']);
    assert.deepEqual(offered({ taken: ['nearer'] }), ['near']);
    assert.deepEqual(offered({ search: 'poljana cicka' }), ['far']);
});

test('the largest plans are offered first once their sizes are known', async () => {
    const plans = [{ cid: 'a', title: 'House', at: [45.8, 16] }, { cid: 'b', title: 'Quarter', at: [45.81, 16] }, { cid: 'c', title: 'Lost', at: [45.8, 16.001] }];
    const answers = { a: { people: 12, jobs: 3 }, b: { people: 2300, jobs: 669, clearedPeople: 50 } };
    const known = await sizes('https://ugt.test/', plans, async url => {
        const cid = url.split('/').at(-2);
        return answers[cid] ? { ok: true, status: 200, json: async () => ({ planCid: cid, buildings: [], totals: answers[cid] }) } : { ok: false, status: 503 };
    });
    assert.deepEqual([...known], [['a', { people: 12, jobs: 3 }], ['b', { people: 2250, jobs: 669 }]]);
    const offered = given => choices(plans, { centre: { lat: 45.8, lng: 16 }, inView: () => true, sizes: given }).map(plan => plan.cid);
    assert.deepEqual(offered(known), ['b', 'a', 'c']);
    assert.deepEqual(offered(undefined), ['a', 'c', 'b']);
});
