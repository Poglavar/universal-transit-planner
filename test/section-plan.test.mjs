// A section of the network: what it covers, where it is cut and what it costs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const page = vm.createContext({});
for (const name of ['track-curve.js', 'saved-lines.js', 'line-services.js', 'section-plan.js']) vm.runInContext(await readFile(new URL(`../web/${name}`, import.meta.url), 'utf8'), page);
// Answers come from another realm, so they are compared as plain copies.
const plainCopy = value => (value == null ? value : JSON.parse(JSON.stringify(value)));
const { costBetween, lengthsBetween } = page.__sectionPlan;
const route = (...args) => { const spans = page.__sectionPlan.route(...args); return spans && plainCopy([...spans]); };
const wholeStretch = (...args) => plainCopy(page.__sectionPlan.wholeStretch(...args));
const runningPart = (...args) => plainCopy(page.__sectionPlan.runningPart(...args));

// Two tracks end to end and a branch from their junction, about 1,000 m each.
const track = (from, to) => ({ latlngs: [from, to], levels: [0, 0], gauge: 'g1000', lengthM: 1000 });
const tracks = [track([45.8, 15.9], [45.8, 15.913]), track([45.8, 15.913], [45.8, 15.926]), track([45.8, 15.913], [45.809, 15.913]), track([46, 16], [46, 16.01])];
const at = (trackIndex, dM) => ({ trackIndex, dM });

test('a section covers the track between its stations, over junctions too', () => {
    const stations = [at(0, 200), at(0, 700), at(1, 300), at(2, 500), at(3, 100)];
    const plain = chosen => route(tracks, stations, chosen) || ['none'];
    assert.deepEqual(plain([0, 1]), [[0, [[200, 700]]]]);
    assert.deepEqual(plain([1, 0]), [[0, [[200, 700]]]], 'either way round');
    assert.deepEqual(plain([0, 2]), [[0, [[200, 1000]]], [1, [[0, 300]]]]);
    assert.deepEqual(plain([2, 1, 3]), [[1, [[0, 300]]], [0, [[700, 1000]]], [2, [[0, 500]]]], 'track passed twice counts once');
    assert.deepEqual(plain([0]), []);
    assert.deepEqual(plain([0, 4]), ['none'], 'no track leads there');
});

test('a stretch is cut beside the platforms, and takes a free end of the track with it', () => {
    const stations = [{ dM: 200, halfSpanM: 30 }, { dM: 700, halfSpanM: 85 }, { dM: 900, halfSpanM: 30 }];
    const cut = (span, rest = {}) => wholeStretch(span, { lengthM: 1000, stations, freeStart: true, freeEnd: true, mayCut: () => true, ...rest });
    assert.deepEqual(cut([200, 700]), [0, 790]);
    assert.deepEqual(cut([200, 700], { freeStart: false }), [165, 790], 'another track goes on from there');
    assert.deepEqual(cut([700, 900]), [610, 1000]);
    assert.deepEqual(cut([700, 900], { lengthM: 1900 }), [610, 935], 'a long free end is built by itself');
    assert.deepEqual(cut([700, 900], { lengthM: 975, freeEnd: false }), [610, 975], 'no sliver is left before a junction');
    assert.deepEqual(cut([0, 1000]), [0, 1000]);
    // No room to cut between two platforms, or no level straight there: it is built to the end.
    assert.deepEqual(cut([200, 700], { mayCut: dM => dM < 700 }), [0, 1000]);
    assert.deepEqual(cut([200, 200], { mayCut: dM => dM > 400 }), [0, 405]);
});

test('a stretch costs its share of the structures it crosses', () => {
    const objects = [{ dM0: 0, dM1: 400, costEur: 400 }, { dM0: 400, dM1: 500, costEur: 9000 }, { dM0: 500, dM1: 1000, costEur: 500 }];
    assert.equal(costBetween(objects, 0, 1000), 9900);
    assert.equal(costBetween(objects, 300, 450), 100 + 4500);
    assert.equal(costBetween(objects, 0, 300) + costBetween(objects, 300, 1000), 9900);
    const atGrade = [{ dM0: null, dM1: null, segments: [{ dM0: 0, dM1: 400 }, { dM0: 600, dM1: 1000 }], costEur: 800 }];
    assert.equal(costBetween(atGrade, 300, 700), 200, 'track on the ground is priced stretch by stretch');
});

test('trains run on the longest built part of a line', () => {
    const stops = built => built.map((is, index) => ({ offsetM: index * 100, built: Boolean(is) }));
    assert.deepEqual(runningPart(stops([1, 1, 0, 1, 1, 1]), [true, true, false, true, true]), { stops: [3, 4, 5], fromM: 300, toM: 500 });
    assert.deepEqual(runningPart(stops([1, 0, 1]), [true, true]), { stops: [0, 2], fromM: 0, toM: 200 }, 'a planned stop on built track is passed');
    assert.deepEqual(runningPart(stops([1, 1]), [false]).stops, []);
    assert.deepEqual(runningPart([], []).stops, []);
});

test('a stretch knows how much of each structure it crosses', () => {
    const objects = [{ dM0: 0, dM1: 400, kind: 'viaduct', costEur: 1 }, { kind: 'at-grade', segments: [{ dM0: 400, dM1: 900 }, { dM0: 1000, dM1: 1200 }], costEur: 1 }, { dM0: 900, dM1: 1000, kind: 'tunnel', costEur: 1 }];
    assert.deepEqual({ ...lengthsBetween(objects, 300, 1100) }, { viaduct: 100, 'at-grade': 600, tunnel: 100 });
    assert.deepEqual({ ...lengthsBetween(objects, 1100, 1200, { tunnel: 5 }) }, { tunnel: 5, 'at-grade': 100 });
});
