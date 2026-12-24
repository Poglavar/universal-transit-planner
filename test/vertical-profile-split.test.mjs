// splitProfileNodes: a route split in two by a join keeps the heights drawn on it, each half
// getting its own nodes plus one at the split, and nothing invented where no height is known.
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
const tunnelCoverRule = loadScript('tunnel-cover-rule.js');
const sandboxed = loadScript('planner-grade/vertical-profile.js', () => tunnelCoverRule);
// Objects from the sandbox have its own Object prototype; compare them as plain data.
const splitProfileNodes = (...args) => {
    const result = sandboxed.splitProfileNodes(...args);
    return result === null ? null : JSON.parse(JSON.stringify(result));
};

test('a split route keeps its drawn heights on both halves, joined at the split height', () => {
    const pvis = [
        { dM: 0, elevAslM: 120 },
        { dM: 400, elevAslM: 100, locked: true },
        { dM: 1000, elevAslM: 130 },
    ];
    const halves = splitProfileNodes(pvis, 600, 110);
    assert.deepEqual(halves.before, [
        { dM: 0, elevAslM: 120, locked: false },
        { dM: 400, elevAslM: 100, locked: true },
        { dM: 600, elevAslM: 110, locked: false },
    ]);
    assert.deepEqual(halves.after, [
        { dM: 0, elevAslM: 110, locked: false },
        { dM: 400, elevAslM: 130, locked: false },
    ]);
});

test('a split on an existing node keeps that node and its lock at the joint', () => {
    const pvis = [
        { dM: 0, elevAslM: 120 },
        { dM: 400, elevAslM: 100, locked: true },
        { dM: 1000, elevAslM: 130 },
    ];
    const halves = splitProfileNodes(pvis, 400.4, 999);
    assert.deepEqual(halves.before.at(-1), { dM: 400.4, elevAslM: 100, locked: true });
    assert.deepEqual(halves.after[0], { dM: 0, elevAslM: 100, locked: true });
    assert.equal(halves.before.length, 2);
    assert.equal(halves.after.length, 2);
});

test('a split with no height at the split point carries nothing rather than inventing one', () => {
    assert.equal(splitProfileNodes([{ dM: 0, elevAslM: 1 }, { dM: 10, elevAslM: 2 }], 5, null), null);
    assert.equal(splitProfileNodes(null, 5, 1), null);
});

test('each half of a split route keeps the ground under it, sampled from its own start', () => {
    const points = [0, 20, 40, 60, 70].map(dM => ({ dM, elevAslM: 100 + dM / 10, source: 'dtm' }));
    const { before, after } = JSON.parse(JSON.stringify(sandboxed.splitTerrainPoints(points, 20, 30)));
    assert.deepEqual(before.map(({ dM, elevAslM }) => [dM, elevAslM]), [[0, 100], [20, 102], [30, 103]]);
    assert.deepEqual(after.map(({ dM, elevAslM }) => [dM, elevAslM]), [[0, 103], [20, 105], [40, 107]]);
    assert.equal(after[1].source, 'dtm');
    assert.equal(sandboxed.splitTerrainPoints(points, 20, 70), null);
});
