import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = name => readFileSync(new URL('../web/' + name + '.js', import.meta.url), 'utf8');
const self = {};
const context = vm.createContext({ self, globalThis: self });
for (const name of ['tunnel-cover-rule', 'planner-grade/vertical-profile', 'planner-grade/line-speed',
    'planner-grade/line-chainage', 'planner-grade/profile-inspector', 'line-chainage-dialog']) {
    vm.runInContext(source(name), context);
}
const api = self.__lineChainage;
const dialog = self.__lineChainageDialog;
const degrees = m => m / 6371000 * 180 / Math.PI;
function route() {
    return {
        latlngs: [[0, 0], [0, degrees(45)], [degrees(50), degrees(45)]],
        verticalProfile: {
            stepM: 20,
            pvis: [{ dM: 0, elevAslM: 100 }, { dM: 95, elevAslM: 101 }],
            elevAslM: [100, 100, 103, 105, 104, 101],
            terrainAslM: [100, null, null, 100, 100, 100],
            regimes: ['at-grade', 'at-grade', 'viaduct', 'viaduct', 'fill', 'at-grade'],
        },
    };
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.001, a + ' vs ' + b);

test('a stepped profile follows every bend, includes intermediate heights and clamps the partial final step', () => {
    const track = route();
    const segment = api.segmentFromProject({ tracks: [track] });
    assert.ok(segment);
    near(segment.lengthM, 95);
    const bend = segment.nodes.find(p => Math.abs(p.dM - 45) < 1e-6);
    near(bend.z, 103.5);
    near(bend.x, degrees(45));
    const at = atM => segment.nodes.find(p => Math.abs(p.dM - atM) < 1e-6);
    near(at(60).z, 105);
    assert.equal(at(60).structure, 'viaduct');
    assert.equal(at(20).terrainZ, null);
    near(segment.nodes.at(-1).dM, 95);
    near(segment.nodes.at(-1).z, 101);
});

test('proposal sections use exact profile station positions, including short sections between samples', () => {
    const track = route();
    const marks = [{ dM: 65.7, name: 'B' }, { dM: 61.5, name: 'A & A' }];
    const segment = api.segmentFromProject({ tracks: [track] }, { stationMarks: marks });
    const line = api.buildLineChainage({ segments: [segment] });
    assert.equal(line.sections.length, 1);
    const row = line.sections[0];
    near(row.fromM, 61.5);
    near(row.toM, 65.7);
    near(row.lengthM, 4.2);
    const html = dialog.tableHtml(line, { proposal: true });
    assert.match(html, /Stacionaža/);
    assert.match(html, /0\+062/);
    assert.match(html, /0\+066/);
    assert.match(html, /A &amp; A/);
    assert.doesNotMatch(html, /Službeno|HŽ|NaN|undefined/);
});

test('a profile is sampled by distance even when the vertex and sample counts happen to match', () => {
    const track = route();
    track.latlngs = [0, 5, 37, 61, 80, 95].map(m => [0, degrees(m)]);
    const segment = api.segmentFromProject({ tracks: [track] });
    near(segment.nodes.find(n => Math.abs(n.dM - 37) < 1e-6).z, 102.55);
    track.verticalProfile.elevAslM[2] = null;
    assert.equal(api.segmentFromProject({ tracks: [track] }), null);
});

test('a selected reference uses current metadata and supports the official comparison', () => {
    const track = route();
    track.reference = { name: 'Zapad – Istok', ref: 'R1', profileId: 'ref-1' };
    const segment = api.segmentFromProject({ tracks: [{}, track] }, { trackIndex: 1 });
    assert.equal(segment.name, 'Zapad – Istok');
    assert.equal(segment.refs[0], 'R1');
    const line = api.buildLineChainage({ segments: [segment], stations: [
        { lat: 0, lng: 0, name: 'Zapad' }, { lat: degrees(50), lng: degrees(45), name: 'Istok' },
    ] });
    assert.equal(line.sections.length, 1);
    assert.match(dialog.tableHtml(line), /Službeno/);
});

test('the dialog uses the selected working profile and project stops without loading another project or railway stations', async () => {
    const transit = source('transit');
    const track = { ...route(), id: 2 };
    const project = { tracks: [{ id: 1 }, track] };
    let result;
    const runtime = {
        project,
        window: {
            __lineChainage: api,
            __lineChainageDialog: { open(line, opts) { result = { line, opts }; } },
        },
        openChainageBtn: {}, setPopupButtonBusy() {}, clearPopupButtonBusy() {},
        ui: (en, hr) => hr, projectIsReference: () => false,
        trackHasFreshAslProfile: t => t === track,
        elevationDockTargetTrack: () => track,
        trackVertexChainages: t => self.__verticalProfile.vertexChainagesMeters(t.latlngs),
        trackProfileStationMarks: () => [{ dM: 30, name: 'A' }, { dM: 70, name: 'B' }],
        setStatusMessage: message => assert.fail(message),
        fetchJsonOrNull: () => assert.fail('unexpected API request'),
    };
    const run = vm.runInNewContext(transit.slice(transit.indexOf('function chainageTrack()'),
        transit.indexOf('function refreshChainageButton()')) + '\nopenChainageDialog', runtime);
    await run();
    assert.equal(result.opts.proposal, true);
    assert.equal(result.line.segments[0].name, 'Trasa 2');
    assert.equal(result.line.sections.length, 3);
    near(result.line.sections[1].lengthM, 40);
    assert.equal(result.line.sections[1].structures.viaducts, 1);
    // At 70 m the profile changes from viaduct to fill. Only the 4.5 m
    // fill there should count, excluding the higher deck at 60 m.
    near(result.line.sections[1].structures.highestFillM, 4.5);
    near(result.line.sections.at(-1).toM, 95);
    const before = result.line.sections[1].maxGradePermille;
    track.verticalProfile.elevAslM[3] = 112;
    await run();
    assert.notEqual(result.line.sections[1].maxGradePermille, before);
    runtime.trackProfileStationMarks = () => [];
    await run();
    assert.equal(result.line.sections.length, 1);
    near(result.line.sections[0].lengthM, 95);
});
