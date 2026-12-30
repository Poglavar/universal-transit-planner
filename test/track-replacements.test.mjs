import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../web/track-replacements.js', import.meta.url), 'utf8');
const mod = { exports: {} };
new Function('module', 'exports', 'window', source)(mod, mod.exports, {});
const api = mod.exports;

test('seedReplacementDecisions seeds replace decision from track.reference without overwriting explicit keep', () => {
    const seeded = api.seedReplacementDecisions({
        reference: {
            segmentKey: 'm603-susak-pecine-rijeka-brajdica',
            ref: 'M603',
            name: 'Sušak-Pećine – Rijeka Brajdica',
        },
        gauge: 'g1435',
    });
    assert.equal(seeded.length, 1);
    assert.deepEqual(seeded[0], {
        target: 'corridor:m603-susak-pecine-rijeka-brajdica',
        action: 'replace',
        mode: 'rail',
        ref: 'M603',
        name: 'Sušak-Pećine – Rijeka Brajdica',
    });

    const kept = api.seedReplacementDecisions({
        replacementDecisions: [{
            target: 'corridor:m603-susak-pecine-rijeka-brajdica',
            action: 'keep',
            ref: 'M603',
        }],
        reference: {
            segmentKey: 'm603-susak-pecine-rijeka-brajdica',
            ref: 'M603',
        },
        gauge: 'g1435',
    });
    assert.equal(kept.length, 1);
    assert.equal(kept[0].action, 'keep');
});

test('splitTrackReplacementDecisions splits explicit polylines and isolates targets per half', () => {
    const latlngsA = [[45.320, 14.458], [45.322, 14.460]];
    const latlngsB = [[45.322, 14.460], [45.324, 14.462]];
    const splitImplicit = api.splitTrackReplacementDecisions([
        { target: 'corridor:m603', action: 'replace', ref: 'M603', mode: 'rail' },
    ], latlngsA, latlngsB);
    assert.equal(splitImplicit.a.length, 1);
    assert.equal(splitImplicit.b.length, 1);
    assert.equal(splitImplicit.a[0].target, 'corridor:m603#a');
    assert.equal(splitImplicit.b[0].target, 'corridor:m603#b');

    const splitExplicit = api.splitTrackReplacementDecisions([
        {
            target: 'corridor:m603',
            action: 'replace',
            ref: 'M603',
            mode: 'rail',
            polyline: [[14.458, 45.320], [14.460, 45.322], [14.462, 45.324]],
        },
    ], latlngsA, latlngsB);
    assert.equal(splitExplicit.a.length, 1);
    assert.equal(splitExplicit.b.length, 1);
    assert.equal(splitExplicit.a[0].polyline.length, 2);
    assert.equal(splitExplicit.b[0].polyline.length, 2);
    assert.deepEqual(splitExplicit.a[0].polyline[1], [14.460, 45.322]);
    assert.deepEqual(splitExplicit.b[0].polyline[0], [14.460, 45.322]);
});

test('setTrackReplacementAction toggles replace and keep immutably', () => {
    const initial = [{ target: 'corridor:m603', action: 'replace', mode: 'rail', ref: 'M603' }];
    const kept = api.setTrackReplacementAction(initial, 'corridor:m603', 'keep');
    assert.equal(initial[0].action, 'replace');
    assert.equal(kept[0].action, 'keep');
});

test('buildRailCivilRunsFromProfile emits contiguous tunnel/formation/viaduct runs and reverses cleanly', () => {
    const profile = {
        stepM: 20,
        regimes: ['at-grade', 'cut', 'tunnel', 'tunnel', 'tunnel', 'fill', 'viaduct', 'viaduct'],
        displayRegimes: ['at-grade', 'at-grade', 'tunnel', 'tunnel', 'tunnel', 'at-grade', 'viaduct', 'viaduct'],
    };
    const runs = api.buildRailCivilRunsFromProfile(profile, 140);
    assert.deepEqual(runs, [
        { startM: 0, endM: 30, structure: 'formation' },
        { startM: 30, endM: 90, structure: 'tunnel' },
        { startM: 90, endM: 110, structure: 'formation' },
        { startM: 110, endM: 140, structure: 'viaduct' },
    ]);

    const reversed = api.reverseRailCivilRuns(runs, 140);
    assert.deepEqual(reversed, [
        { startM: 0, endM: 30, structure: 'viaduct' },
        { startM: 30, endM: 50, structure: 'formation' },
        { startM: 50, endM: 110, structure: 'tunnel' },
        { startM: 110, endM: 140, structure: 'formation' },
    ]);

    const chainages = api.computeCumulativeChainagesM([
        [14.458, 45.320, 4],
        [14.459, 45.320, 4],
        [14.460, 45.320, 4],
    ], 140);
    assert.equal(chainages.length, 3);
    assert.equal(chainages[0], 0);
    assert.equal(chainages[2], 140);
});

test('transit.js wires replacementDecisions across hydrate, split, save, walk, cab, and inspector UI', async () => {
    const transit = await readFile(new URL('../web/transit.js', import.meta.url), 'utf8');
    assert.match(transit, /seedReplacementDecisions/);
    assert.match(transit, /splitTrackReplacementDecisions/);
    assert.match(transit, /buildProjectReplacementDecisionsFor3D/);
    assert.match(transit, /plannerCabCivilAndReplacementProps/);
    assert.match(transit, /sel-replacement-toggle/);
});
