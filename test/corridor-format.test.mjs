import test from 'node:test';
import assert from 'node:assert/strict';
import '../web/corridor-format.js';
const { encodeProject, decodeProject, importProject, fromProject, baseline, engineeringFor } = globalThis.__corridorFormat;
const track = { gauge: 'g1000', trackCount: 1, latlngs: [[45.81, 15.96], [45.82, 15.96]], levels: [-1, 0.45],
    electrificationSegments: [{ startM: 0, endM: 42, voltage: '600' }],
    verticalProfile: { inputRevision: 'example', stepM: 11, elevAslM: [112.123, 116, 121], terrainAslM: [123, null, 112],
        pvis: [{ dM: 0, locked: true }], datum: 'asl', geomHash: 'unmodified' } };
const data = { version: 15, tracks: [track, { gauge: 'monorail', latlngs: track.latlngs, levels: [1, 1] }],
    stations: [{ trackIndex: 1, latlng: track.latlngs[0] }], lines: [{ trackIndex: 0, trainCount: 3 }], transferLinks: [] };
const copy = obj => JSON.parse(JSON.stringify(obj));
test('stored corridors keep profiles, implicit track count, monorail and project references exactly', () => {
    const source = copy(data), stored = encodeProject(data);
    assert.ok(stored.tracks.every(t => !t.latlngs && !t.verticalProfile && t.engineering.schema === 'corridor/v1'));
    assert.equal(stored.tracks[0].osm.elements[1].tags['cb:level'], '0.45');
    assert.deepEqual(decodeProject(copy(stored)), data);
    assert.deepEqual(encodeProject(decodeProject(copy(stored))), stored);
    assert.deepEqual(data, source);
});
test('mixed UGT membership and service indices survive reordered designs', () => {
    const [a, b] = fromProject(encodeProject(data));
    const file = { designs: [{ cid: 'park', content: {} }, ...[b, a].map((definition, i) => ({ cid: 'd' + i, content: { roadProposal: { definition } } }))] };
    const view = importProject(file);
    assert.deepEqual(view.corridorSource.designCids, ['park', 'd0', 'd1']);
    assert.equal(view.tracks[1].gauge, 'monorail');
    assert.deepEqual(view.tracks[0].verticalProfile, track.verticalProfile);
    assert.deepEqual(view.stations, data.stations);
    assert.deepEqual(view.lines, data.lines);
});
test('roads, shared streets and separate track sketches retain level context and stock heights', () => {
    for (const [tags, step] of [[{ highway: 'road' }, 6], [{ railway: 'rail' }, 10],
        [{ highway: 'road', 'cb:lanes': 'driving:3|rail:2.75:gauge=1000' }, 6]]) {
        const { osm } = encodeProject(data).tracks[0];
        osm.elements.at(-1).tags = tags;
        const result = engineeringFor(osm);
        assert.deepEqual(result.alignments[0].relativeProfile.offsetsM, [-step, step * 0.45]);
        assert.equal(engineeringFor(osm, null, null, { migrate: true }).alignments[0].relativeProfile, undefined);
        if (!tags.railway && !tags['cb:lanes']) assert.throws(() => importProject(osm), /no rail/);
    }
});
test('point measurements survive exchange without becoming heights at relocated controls', () => {
    const { osm } = encodeProject(data).tracks[0];
    osm.elements[0].tags.ele = '127.015';
    const imported = importProject(osm);
    const read = () => encodeProject(imported).tracks[0].osm.elements[0].tags.ele;
    assert.equal(read(), '127.015');
    imported.tracks[0].latlngs[0][1] += 0.001;
    assert.equal(read(), undefined);
    assert.equal(imported.tracks[0].corridorContext.elevations[0], '127.015');
});
test('unresolved edits, missing nodes, duplicate ids, missing heights and incompatible versions are refused', () => {
    const { osm, engineering } = encodeProject(data).tracks[0];
    const before = baseline(osm);
    osm.elements[0].lat += 0.01;
    assert.throws(() => engineeringFor(osm, engineering, before), /invalidate/);
    osm.elements.at(-1).nodes[0] = 77;
    assert.throws(() => importProject(osm), /missing nodes/);
    const invalid = copy(data);
    invalid.tracks[0].verticalProfile.elevAslM[0] = null;
    assert.throws(() => encodeProject(invalid), /height/);
    assert.throws(() => decodeProject(data), /v16/);
    const duplicate = encodeProject(data).tracks[0].osm;
    duplicate.elements.push(duplicate.elements[0]);
    assert.throws(() => importProject(duplicate), /duplicate/);
});
