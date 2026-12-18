// Heights stay continuous where tracks meet and where a track is drawn longer: a branch leaves
// at its parent's rail height (junction-heights.js), and an extension is solved for its new part
// from the old end's height while the part already drawn keeps its nodes (extendCarriedProfile).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function loadScript(relativePath, requireFn = () => { throw new Error('unexpected require'); }) {
    const module = { exports: {} };
    const url = new URL(`../web/${relativePath}`, import.meta.url);
    vm.runInNewContext(readFileSync(url, 'utf8'), { module, require: requireFn }, { filename: relativePath });
    return module.exports;
}
const { junctionPins } = loadScript('planner-grade/junction-heights.js');
const solver = loadScript('planner-grade/grade-solver.js');
const plain = (value) => JSON.parse(JSON.stringify(value));

const ORIGIN = [45.8, 15.95];
const M_PER_DEG_LAT = 111195;
const ll = (x, y) => [ORIGIN[0] + y / M_PER_DEG_LAT, ORIGIN[1] + x / (M_PER_DEG_LAT * Math.cos(ORIGIN[0] * Math.PI / 180))];

// The parent: 1 km east-west, its rail climbing from 100 m to 120 m a.s.l.
const parent = {
    latlngs: [ll(-500, 0), ll(500, 0)],
    elevAt: (dM) => 100 + dM * 0.02,
};

test('a branch drawn off a line starts at that line\'s rail height', () => {
    // Leaves the parent 300 m from its start (where the rail is at 106 m) and heads north.
    const branch = [ll(-200, 0), ll(-200, 400)];
    const pins = plain(junctionPins(branch, null, [parent]));
    assert.equal(pins.length, 1);
    assert.equal(pins[0].dM, 0);
    assert.ok(Math.abs(pins[0].elevAslM - 106) < 0.05, `${pins[0].elevAslM}`);
});

test('a track that ends on a line gets a pin at its end; a free end gets none', () => {
    const joining = [ll(100, 400), ll(100, 0)];
    const pins = plain(junctionPins(joining, null, [parent]));
    assert.equal(pins.length, 1);
    assert.ok(pins[0].dM > 399 && pins[0].dM < 401);
    assert.ok(Math.abs(pins[0].elevAslM - 112) < 0.05);

    const free = [ll(-200, 50), ll(-200, 400)];
    assert.equal(junctionPins(free, null, [parent]).length, 0);
    const unknownHeight = { latlngs: parent.latlngs, elevAt: () => null };
    assert.equal(junctionPins([ll(-200, 0), ll(-200, 400)], null, [unknownHeight]).length, 0);
});

// Ground rising 30 m over the second half of a 1 km route.
const rising = Array.from({ length: 51 }, (_, i) => ({ dM: i * 20, elevAslM: i * 20 <= 500 ? 100 : 100 + (i * 20 - 500) * 0.06 }));
const carried = [
    { dM: 0, elevAslM: 100, locked: false },
    { dM: 250, elevAslM: 104, locked: true },
    { dM: 500, elevAslM: 100, locked: false },
];

test('a track drawn further keeps its old nodes and climbs with the ground on the new part', () => {
    const joined = plain(solver.extendCarriedProfile(rising, carried, { maxGradePct: 4 }));
    assert.deepEqual(joined.slice(0, 3), carried);
    const added = joined.slice(3);
    assert.ok(added.length >= 1 && added.every((pvi) => pvi.dM > 500));
    const end = joined[joined.length - 1];
    assert.ok(Math.abs(end.dM - 1000) < 1e-6);
    // Flat continuation would hold 100 m; the ground ends at 130 m.
    assert.ok(end.elevAslM > 115, `end height ${end.elevAslM}`);
    const derived = solver.deriveProfileFromPvis(rising, joined, { maxGradePct: 4 });
    assert.equal(derived.violations.length, 0, JSON.stringify(derived.violations));
});

test('a track drawn further at its start is solved back from the old start', () => {
    const shifted = carried.map((pvi) => ({ ...pvi, dM: pvi.dM + 500 }));
    const falling = rising.map((point) => ({ dM: point.dM, elevAslM: rising[50 - point.dM / 20].elevAslM }));
    const joined = plain(solver.extendCarriedProfile(falling, shifted, { maxGradePct: 4 }));
    assert.deepEqual(joined.slice(-3), shifted);
    assert.equal(joined[0].dM, 0);
    assert.ok(joined[0].elevAslM > 115, `start height ${joined[0].elevAslM}`);
});

test('nodes that already span the track need no extension', () => {
    const full = [...carried, { dM: 1000, elevAslM: 130, locked: false }];
    assert.equal(solver.extendCarriedProfile(rising, full, { maxGradePct: 4 }), null);
});
