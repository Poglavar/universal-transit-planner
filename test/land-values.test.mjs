// The money side of a UGT plan: prices from the service, the game's settings, and what is kept with a saved game.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as turf from '@turf/turf';

globalThis.__TRANSIT_CITY_CONFIG__ = JSON.parse(await readFile(new URL('../config/cities/zagreb.json', import.meta.url), 'utf8'));
for (const name of ['game-params', 'ugt-plan', 'land-values']) await import(`../web/${name}.js`);

const { load, read, value, residualPerFloorM2, parcelPrices } = globalThis.LandValues;
const { valueOf } = globalThis.__gameParams;
const settings = (changes = {}) => key => valueOf(changes, key);
// A square of `m` metres at an offset in metres from a point in Zagreb.
const square = (x, y, m) => {
    const lon = 16 + x / 77800, lat = 45.8 + y / 111200, w = m / 77800, h = m / 111200;
    return { type: 'Polygon', coordinates: [[[lon, lat], [lon + w, lat], [lon + w, lat + h], [lon, lat + h], [lon, lat]]] };
};
const plot = (key, x) => ({ key, geometry: square(x, 0, 50), areaM2: 2500 });
const effects = {
    plots: [plot('pays', 0), plot('loses', 60), plot('empty', 120)],
    buildings: [{ plotKey: 'pays', floorAreaM2: 2400, floors: 6 }, { plotKey: 'loses', floorAreaM2: 2400, floors: 6 }],
    publicLand: [{ key: 'park', kind: 'park', geometry: square(0, 100, 100), areaM2: 10000 }, { key: 'road', kind: 'road', geometry: square(200, 100, 100), areaM2: 10000 }],
    // A house inside the park, one it cuts in half, one on land not on record as private.
    cleared: [{ key: '1', geometry: square(10, 110, 10), share: 1 }, { key: '2', geometry: square(90, 140, 10), share: 0.5 }, { key: '3', geometry: square(210, 110, 10), share: 1 }],
};
const land = {
    buildCostEurM2: 1649,
    plots: { pays: { cityShare: 1, landEurM2: 160, newFlatEurM2: 3127, basis: 'assessed' }, loses: { cityShare: 0.4, landEurM2: 160, newFlatEurM2: 1990, basis: 'nearby' }, empty: { cityShare: 0, landEurM2: null, newFlatEurM2: 3000, basis: null } },
    pieces: { park: [{ parcelId: 7, areaM2: 120, landEurM2: 160 }], road: [] },
    buildings: [{ id: 1, parcelId: 7, valueEur: 50000 }, { id: 2, parcelId: 8, valueEur: 80000 }],
};
const plotsOf = (changes, stations = []) => Object.fromEntries(value(effects, land, settings(changes), stations, turf).plots.map(item => [item.key, item.land]));

test('a plot is worth what its buildings leave for the land, never less than today', () => {
    const { pays, loses, empty } = plotsOf();
    assert.deepEqual([pays.cityShare, pays.todayEur, pays.chargeEur], [1, 400_000, 2400 * 48]);
    assert.ok(Math.abs(pays.planEur / 2400 - 358) < 1, String(pays.planEur / 2400));
    assert.equal(loses.planEur, loses.todayEur);
    assert.deepEqual([empty.todayEur, empty.planEur, empty.chargeEur], [null, null, 0]);
    const at = (newFlatEurM2, floors) => residualPerFloorM2({ newFlatEurM2, buildCostEurM2: 1649, floors, margin: 0.07 });
    assert.ok(at(2843, 20) < at(2843, 6) && at(3500, 6) > at(2843, 6));
});

test('each setting moves the prices it names', () => {
    const { pays } = plotsOf();
    assert.equal(plotsOf({ landPrice: 200 }).pays.todayEur, 800_000);
    for (const changes of [{ flatPrice: 110 }, { buildingCost: 90 }, { developerMargin: 0 }]) assert.ok(plotsOf(changes).pays.planEur > pays.planEur, JSON.stringify(changes));
    assert.equal(plotsOf({ chargeEurM3: 0 }).pays.chargeEur, 0);
    const [park, road] = value(effects, land, settings({ streetCost: 200 }), [], turf).publicLand;
    assert.deepEqual([park.costEur, road.costEur], [690_000, 3_450_000]);
});

test('land within 500 m of a station with trains is worth more to sell and no more to buy', () => {
    const near = [[45.8, 16]], far = [[45.81, 16]];
    assert.equal(plotsOf({}, near).pays.todayEur, 420_000);
    assert.equal(plotsOf({}, far).pays.todayEur, 400_000);
    const bought = stations => value(effects, land, settings(), stations, turf).publicLand[0].purchases;
    assert.deepEqual(bought(near), bought(far));
    const parcel = { market_value_eur: 100_000, buildings_value_eur: 75_000, geometry: square(0, 0, 20) };
    assert.deepEqual(parcelPrices(parcel, settings(), near, turf), { nearStation: true, landEur: 100_000, saleEur: 105_000, expropriationEur: 175_000 });
    assert.equal(parcelPrices({ ...parcel, market_value_eur: null }, settings(), near, turf).expropriationEur, 0);
});

test('the city buys the parcels under a park and the buildings it clears there, by the share it takes', () => {
    const [park, road] = value(effects, land, settings(), [], turf).publicLand;
    assert.deepEqual(park.purchases[0], { parcelId: 7, landEur: 19200, buildingsEur: 50000 });
    assert.ok(Math.abs(park.purchases[1].buildingsEur - 40000) < 400, String(park.purchases[1].buildingsEur));
    assert.deepEqual(road.purchases, []);
});

test('ownership and prices are asked once each, and any price service can answer', async () => {
    const asked = [];
    const parcel = { parcelId: 7, areaM2: 120, point: { type: 'Point', coordinates: [16, 45.8] } };
    const fetchImpl = async (url, { body }) => {
        const { shapes, buildings } = JSON.parse(body);
        asked.push([url, shapes.length, buildings?.length]);
        return { ok: true, json: async () => (url === 'held' ? { shapes: shapes.map((_, index) => ({ cityShare: index ? 0 : 1, private: index === 3 ? [parcel] : [] })), buildings: land.buildings }
            : { provider: { name: 'Other' }, buildCostEurM2: 1000, prices: shapes.map((_, index) => ({ landEurM2: 100 + index, newFlatEurM2: 2500, basis: 'estimate' })) }) };
    };
    const answer = await load({ pricesUrl: 'price', holdingsUrl: 'held' }, effects, fetchImpl);
    assert.deepEqual(asked, [['held', 5, 3], ['price', 4, undefined]]);
    assert.deepEqual(answer.pieces, { park: [{ parcelId: 7, areaM2: 120, landEurM2: 103 }], road: [] });
    assert.deepEqual(answer.plots.pays, { cityShare: 1, landEurM2: 100, newFlatEurM2: 2500, basis: 'estimate' });
    assert.deepEqual(read(JSON.parse(JSON.stringify(answer))), answer);
    const priced = await load({ pricesUrl: 'price', holdingsUrl: null }, effects, fetchImpl);
    assert.equal(priced.plots.pays.cityShare, 0);
    const none = await load({ pricesUrl: 'price', holdingsUrl: 'held' }, effects, async () => ({ ok: false, status: 404 }));
    assert.deepEqual([none.plots.pays.cityShare, none.plots.pays.landEurM2], [0, null]);
    await assert.rejects(load({ pricesUrl: 'price' }, effects, async () => ({ ok: false, status: 503 })));
});

test('saved prices are read as numbers, whatever was written there', () => {
    const hostile = '<img src=x>';
    const kept = read({ provider: 5, buildCostEurM2: hostile, plots: { a: { cityShare: 9, landEurM2: -1, newFlatEurM2: hostile, basis: hostile }, b: null }, pieces: { p: [{ parcelId: hostile }, null, { parcelId: 3, areaM2: hostile }] }, buildings: hostile });
    assert.equal(JSON.stringify(kept).includes('<img'), false);
    assert.deepEqual(kept.plots.a, { cityShare: 1, landEurM2: null, newFlatEurM2: null, basis: null });
    assert.deepEqual(kept.pieces.p, [{ parcelId: 3, areaM2: 0, landEurM2: 0 }]);
    assert.equal(read(null), null);
    assert.equal(read({ plots: 'x' }), null);
});
