// An electrification edit from the first node to the last covers the whole route: node distances
// and the route length are measured with formulas that differ by millimetres.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const module = { exports: {} };
vm.runInNewContext(
    readFileSync(new URL('../web/track-electrification.js', import.meta.url), 'utf8'),
    { module, globalThis: {} },
    { filename: 'track-electrification.js' },
);
const {
    authoredDefaultFields, nodeDistancesOnLength, applyElectrificationRange,
    fieldsForAuthoredChoice, summarizeElectrificationSegments,
} = module.exports;

test('newly authored tracks default to overhead electrification for both gauges', () => {
    assert.equal(authoredDefaultFields('g1000').electrified, 'contact_line');
    assert.equal(authoredDefaultFields('g1435').electrified, 'contact_line');
});

test('a range from the first node to the last covers the whole route', () => {
    const lengthM = 5879.070039257835;
    const nodes = nodeDistancesOnLength([0, 2950.4, 5879.061918751654], lengthM);
    assert.equal(nodes[0], 0);
    assert.equal(nodes.at(-1), lengthM);
    assert.ok(Math.abs(nodes[1] - 2950.4) < 0.01);
    const updated = applyElectrificationRange([], nodes[0], nodes.at(-1), fieldsForAuthoredChoice('no'), lengthM);
    assert.equal(summarizeElectrificationSegments(updated, lengthM).status, 'none');
    // The last section alone reaches the end too.
    const last = applyElectrificationRange([], nodes[1], nodes[2], fieldsForAuthoredChoice('no'), lengthM);
    assert.equal(summarizeElectrificationSegments(last, lengthM).unknown, nodes[1]);
});
