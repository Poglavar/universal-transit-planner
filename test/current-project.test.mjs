import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const world = vm.createContext({ TextEncoder });
for (const name of ['planner-project-lifecycle', 'transit-pricing', 'project-export', 'network-thumbnail']) {
    vm.runInContext(await readFile(new URL('../web/' + name + '.js', import.meta.url), 'utf8'), world);
}
const { isCurrentProject, PROJECT_VERSION } = world.__plannerProjectLifecycle;
const { paths } = world.NetworkThumbnail;
const track = { gauge: 'g1000', latlngs: [[1, 0], [1, 1], [1, 2]], levels: [0, 0, -1] };
const data = { version: 15, tracks: [track], lines: [{ trackIndex: 0, trainCount: 2 }],
    stations: [{ trackIndex: 0, latlng: [1, 1] }], transferLinks: [] };

test('only current saves with separate tracks load, including whole-track services', () => {
    assert.equal(PROJECT_VERSION, 15);
    assert.ok(isCurrentProject(data));
    assert.ok(isCurrentProject({ ...data, tracks: [{ ...track, verticalProfile: { inputRevision: 'terrain-bilinear-v5' } }] }));
    assert.equal(isCurrentProject({ ...data, version: 14 }), false);
    assert.equal(isCurrentProject({ ...data, tracks: [{ ...track, verticalProfile: {} }] }), false);
    assert.equal(isCurrentProject({ ...data, lines: [track] }), false);
    assert.equal(isCurrentProject({ ...data, tracks: [{ ...track, levels: [0] }] }), false);
});

test('export, pricing and previews use track geometry only', () => {
    const legacy = { version: 2, lines: [track] };
    assert.equal(isCurrentProject(legacy), false);
    assert.equal(paths(legacy), null);
    assert.equal(world.TransitPricing.normalizeProjectData(legacy).tracks.length, 0);
    assert.throws(() => world.__transitProjectExport.createProjectExportFiles(legacy), /trasa/);
    const { summary } = world.__transitProjectExport.createProjectExportFiles({ id: 2, project_data: data });
    assert.equal(summary.trackCount, 1);
    assert.equal(summary.stationCount, 1);
    assert.equal(summary.lineCount, 1);
    assert.equal(world.TransitPricing.normalizeProjectData(data).tracks[0].levels[2], -1);
});

test('the preview fits tracks and stops together and splits off tunnels at the shared node', () => {
    assert.deepEqual({ ...paths(data) }, {
        surface: 'M3.0,20.0L30.0,20.0', tunnel: 'M30.0,20.0L57.0,20.0', stops: 'M30.0,20.0h0',
    });
    const broken = { latlngs: [[1, 1], [0, 1], null, ['<bad>', 4], [-1, 1]] };
    assert.equal(paths({ tracks: [broken] }).surface, 'M30.0,3.0L30.0,20.0');
    assert.equal(paths({ stations: [{ latlng: [2, 1] }] }).stops, 'M30.0,20.0h0');
    assert.equal(paths({ tracks: [{ latlngs: [[null, 1], [NaN, 2]] }] }), null);
});

test('the route editor warns about a short saved level run without changing its vertices', async () => {
    const editor = vm.createContext({
        window: { __routeEditHistory: { createHistory() { return {}; } } },
        document: { addEventListener() {} },
        isFullTrackLevel: Number.isInteger,
        distanceMetersLatLng: () => 40,
    });
    vm.runInContext(await readFile(new URL('../web/route-edit.js', import.meta.url), 'utf8'), editor);
    const saved = { latlngs: [[1, 0], [1, 1], [1, 2]], levels: [0, -1, -1] };
    const before = structuredClone(saved);
    const [warning] = editor.getShortFullLevelRunDetails(saved);
    assert.equal(warning.requiredM, 50);
    assert.equal(warning.shortfallM, 10);
    assert.deepEqual(saved, before);
});
