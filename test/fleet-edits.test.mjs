// A wiring guard, not a behaviour test (the planner has no browser test setup of its own): the
// three places where the author adds or deletes a train must mark the proposal as changed, or
// Save stays closed after a change of the fleet alone. Opening the cab also adds a train where
// a line has none, and must not mark anything. Checked in the page by hand on 2026-12-17.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const planner = await readFile(new URL('../web/transit.js', import.meta.url), 'utf8');
const count = pattern => (planner.match(pattern) || []).length;

test('adding a train from the depot popup or the line sheet marks the proposal as changed', () => {
    assert.equal(count(/if \(addTrainToLine\(line, depotOffset \|\| 0\)\) markProjectDirty\(\);/g), 1);
    assert.equal(count(/if \(addTrainToLine\(line\)\) markProjectDirty\(\);/g), 1);
});

test('deleting a train marks the proposal as changed', () => {
    assert.equal(count(/removeTrainFromLine\(line, train\);\s+if \(\(line\.trains \|\| \[\]\)\.length < trainsBefore\) markProjectDirty\(\);/g), 1);
});

test('no other call that adds a train marks the proposal (the cab puts one on an empty line)', () => {
    assert.equal(count(/addTrainToLine\(/g), 5, 'the function, two author paths and two cab paths');
    assert.equal(count(/addTrainToLine\([^)]*\)\) markProjectDirty\(\)/g), 2);
});
