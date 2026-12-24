// clearance-requirements.js: which existing roads and railways force a drawn track over or under
// them. Proposal 13 runs along the Jankomir overpass (OSM way 108119494) and must ride it over
// Ljubljanska avenija; ordinary streets, sidings and tram tracks stay crossable at grade.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// The browser scripts are classic UMD files in an ES-module package, so they run in a sandbox
// with a CommonJS `module`, as the other tests here load them.
function loadScript(relativePath, requireFn = () => { throw new Error('unexpected require'); }) {
    const module = { exports: {} };
    const url = new URL(`../web/${relativePath}`, import.meta.url);
    vm.runInNewContext(readFileSync(url, 'utf8'), { module, require: requireFn }, { filename: relativePath });
    return module.exports;
}
const roadCrossing = loadScript('planner-grade/road-crossing.js');
const selfCrossing = loadScript('planner-grade/self-crossing.js');
const tunnel = loadScript('tunnel-cover-rule.js');
const { findClearanceRequirements, CLEARANCE, ALONG_EVIDENCE, roadQueryPieces } = loadScript(
    'planner-grade/clearance-requirements.js',
    (name) => (name.includes('tunnel-cover') ? tunnel : name.includes('road-crossing') ? roadCrossing : selfCrossing),
);
const plain = (value) => JSON.parse(JSON.stringify(value));
const fixture = JSON.parse(readFileSync(new URL('./fixtures/proposal-13-jankomir.json', import.meta.url), 'utf8'));

// Synthetic features near Zagreb, placed in metres east (x) and north (y) of an origin.
const ORIGIN = [45.8, 15.95];
const M_PER_DEG_LAT = 111195;
const ll = (x, y) => [ORIGIN[0] + y / M_PER_DEG_LAT, ORIGIN[1] + x / (M_PER_DEG_LAT * Math.cos(ORIGIN[0] * Math.PI / 180))];
const line = (...xy) => xy.map(([x, y]) => ll(x, y));
const feature = (properties, ...xy) => ({
    type: 'Feature',
    properties,
    geometry: { type: 'LineString', coordinates: line(...xy).map(([lat, lng]) => [lng, lat]) },
});
// A straight east-west track 1 km long through the origin.
const TRACK = line([-500, 0], [500, 0]);

test('proposal 13 rides the Jankomir overpass over both carriageways of Ljubljanska avenija', () => {
    const result = plain(findClearanceRequirements(fixture.latlngs, { roads: fixture.roads, rails: fixture.rails }));
    assert.equal(result.requirements.length, 1);
    const [requirement] = result.requirements;
    assert.equal(requirement.kind, 'along-bridge');
    assert.equal(requirement.mode, 'over');
    assert.deepEqual(requirement.osmWayIds, ['108119494']);
    assert.equal(requirement.dMs.length, 2);
    for (const dM of requirement.dMs) assert.ok(dM > 860 && dM < 890, `crossing at ${dM}`);
    assert.deepEqual(requirement.over, { minM: CLEARANCE.road.overMinM, targetM: CLEARANCE.road.overTargetM });
    assert.match(requirement.label, /Jankomir.*Ljubljanska avenija/);
    const avenue = result.crossings.filter((crossing) => crossing.name === 'Ljubljanska avenija');
    assert.equal(avenue.length, 2);
});

test('a route along Ljubljanska avenija passes under the same overpass with nothing to clear', () => {
    // East-west under the bridge, which stands at about 45.7973, 15.8830.
    const under = [[45.79733, 15.8800], [45.79733, 15.8860]];
    const result = plain(findClearanceRequirements(under, { roads: fixture.roads, rails: fixture.rails }));
    assert.deepEqual(result.requirements, []);
    assert.deepEqual(result.structureConstraints, []);
    const bridge = result.crossings.find((crossing) => crossing.osmId === '108119494');
    assert.ok(bridge, 'the route crosses the bridge way');
    assert.equal(bridge.separated, true);
});

test('brushing past the end of a bridge is not running along it', () => {
    const bridge = feature({ highway: 'secondary', name: 'Most', bridge: 'yes', osm_id: 1 }, [0, -30], [0, -230]);
    const road = feature({ highway: 'primary', name: 'Donja', osm_id: 2 }, [-100, -100], [100, -100]);
    // The track runs north-south for 15 m beside the bridge's north end, then turns away east.
    const brush = line([0, 20], [0, -45], [300, -45]);
    const result = plain(findClearanceRequirements(brush, { roads: [bridge, road] }));
    assert.deepEqual(result.requirements, []);
    assert.deepEqual(result.structureConstraints, []);
});

test('motorways, trunk roads and main railways must be crossed over or under; streets, sidings and trams need not', () => {
    const roads = [
        feature({ highway: 'motorway', name: 'A3', osm_id: 10 }, [-300, -200], [-300, 200]),
        feature({ highway: 'secondary', name: 'Ulica', osm_id: 11 }, [-100, -200], [-100, 200]),
        feature({ highway: 'trunk', name: 'Nadvožnjak', bridge: 'yes', layer: '1', osm_id: 12 }, [50, -200], [50, 200]),
    ];
    const rails = [
        { ...feature({ railway_type: 'rail', name: 'Pruga', tags: { usage: 'main' } }, [200, -200], [200, 200]) },
        { ...feature({ railway_type: 'rail', tags: { service: 'siding' } }, [300, -200], [300, 200]) },
        { ...feature({ railway_type: 'tram' }, [400, -200], [400, 200]) },
    ];
    const { requirements } = plain(findClearanceRequirements(TRACK, { roads, rails }));
    assert.equal(requirements.length, 2);
    const [motorway, railway] = requirements;
    assert.equal(motorway.mode, 'over-or-under');
    assert.ok(Math.abs(motorway.dMs[0] - 200) < 1);
    assert.deepEqual(motorway.over, { minM: CLEARANCE.road.overMinM, targetM: CLEARANCE.road.overTargetM });
    assert.deepEqual(motorway.under, { maxM: CLEARANCE.road.underMaxM, targetM: CLEARANCE.road.underTargetM });
    assert.ok(Math.abs(railway.dMs[0] - 700) < 1);
    assert.deepEqual(railway.over, { minM: CLEARANCE.rail.overMinM, targetM: CLEARANCE.rail.overTargetM });
    assert.equal(CLEARANCE.rail.overMinM, 8);
});

test('a river is crossed over or under from bank to bank; a ditch is not a crossing', () => {
    const water = (...rings) => ({ type: 'Feature', properties: { subtype: 'river' }, geometry: { type: 'Polygon',
        coordinates: rings.map((ring) => line(...ring).map(([lat, lng]) => [lng, lat])) } });
    const box = (x0, x1, y = 400) => [[x0, -y], [x1, -y], [x1, y], [x0, y], [x0, -y]];
    const over = (...waters) => plain(findClearanceRequirements(TRACK, { waters })).requirements;
    const near = (dMs, expected) => dMs.forEach((dM, i) => assert.ok(Math.abs(dM - expected[i]) < 1, `${dMs} is not ${expected}`));

    const [river, ...others] = over(water(box(0, 100)));
    assert.deepEqual(others, []);
    assert.deepEqual([river.kind, river.mode], ['water', 'over-or-under']);
    assert.deepEqual(river.over, { minM: CLEARANCE.road.overMinM, targetM: CLEARANCE.road.overTargetM });
    near(river.dMs, [500, 520, 540, 560, 580, 600]);

    assert.deepEqual(over(water(box(0, 6))), [], 'a ditch');
    assert.deepEqual(over(water(box(0, 100).map(([x, y]) => [x, y + 900]))), [], 'water beside the track');
    // An island wide enough to stand on parts the crossing in two.
    const island = over(water(box(0, 200), box(60, 140, 100)));
    assert.deepEqual(island.map(({ dMs }) => [dMs[0], dMs.at(-1)].map(Math.round)), [[500, 560], [640, 700]]);
    // A track that ends in a lake is over water to its end.
    near([over(water(box(450, 900)))[0].dMs.at(-1)], [1000]);
});

test('road requests split inside a long leg and keep bends and endpoints', () => {
    const points = line([0, 0], [1000, 0], [1000, 5100], [1000, 5100], [1500, 5100]);
    const pieces = plain(roadQueryPieces(points, [0, 1000, 6100, 6100, 6600], 2000));
    assert.equal(pieces.length, 4);
    assert.deepEqual(pieces[0].slice(0, 2), points.slice(0, 2));
    assert.deepEqual(pieces.at(-1).at(-1), points.at(-1));
    for (let i = 1; i < pieces.length; i++) {
        assert.deepEqual(pieces[i][0], pieces[i - 1].at(-1));
        assert.ok(Math.abs(pieces[i][0][0] - line([1000, i * 2000 - 1000])[0][0]) < 1e-8);
    }
    assert.equal(roadQueryPieces(points.slice(0, 2), [0, 2000], 2000).length, 1);
});

test('a bridge with nothing underneath to measure from stays a soft structure constraint', () => {
    // A river bridge: the track runs along it and crosses no road or railway there.
    const bridge = feature({ highway: 'primary', name: 'Most preko Save', bridge: 'yes', osm_id: 20 }, [-150, 3], [150, 3]);
    const result = plain(findClearanceRequirements(TRACK, { roads: [bridge] }));
    assert.deepEqual(result.requirements, []);
    assert.equal(result.structureConstraints.length, 1);
    const [constraint] = result.structureConstraints;
    assert.equal(constraint.type, 'bridge');
    assert.equal(constraint.evidence, ALONG_EVIDENCE);
    assert.deepEqual(constraint.osmWayIds, ['20']);
    assert.ok(Math.abs(constraint.dM0 - 350) < 5 && Math.abs(constraint.dM1 - 650) < 5,
        `${constraint.dM0}–${constraint.dM1}`);
});
