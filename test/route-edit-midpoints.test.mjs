// Unit tests for where edit mode puts its "+" handles between route nodes
// (web/route-edit-midpoints.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function load(file) {
    const module = { exports: {} };
    vm.runInNewContext(readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8'), { module, globalThis: {} }, { filename: file });
    return module.exports;
}

// Objects made in the sandbox have its prototypes; a JSON round-trip makes them comparable here.
const loaded = load('route-edit-midpoints.js');
const midpointHandles = (...args) => JSON.parse(JSON.stringify(loaded.midpointHandles(...args)));

test('every stretch long enough on screen gets a "+" at its middle', () => {
    const handles = midpointHandles([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 60 }], { minSegmentPx: 50 });
    assert.deepEqual(handles, [
        { segmentIndex: 0, x: 50, y: 0 },
        { segmentIndex: 1, x: 100, y: 30 },
    ]);
});

test('short stretches get none, so a "+" never sits on top of the node handles', () => {
    const handles = midpointHandles([{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 200, y: 0 }], { minSegmentPx: 48 });
    assert.deepEqual(handles.map(handle => handle.segmentIndex), [1]);
});

test('a "+" whose middle is off screen is left out, and the count is capped', () => {
    const viewport = { width: 300, height: 300 };
    const offScreen = midpointHandles([{ x: 250, y: 10 }, { x: 450, y: 10 }], { minSegmentPx: 48, viewport });
    assert.deepEqual(offScreen, []);

    const many = Array.from({ length: 50 }, (_, index) => ({ x: index * 100, y: 0 }));
    assert.equal(midpointHandles(many, { minSegmentPx: 48, maxHandles: 5 }).length, 5);
});

test('missing input yields no handles', () => {
    assert.deepEqual(midpointHandles(null), []);
    assert.deepEqual(midpointHandles([{ x: 0, y: 0 }]), []);
});
