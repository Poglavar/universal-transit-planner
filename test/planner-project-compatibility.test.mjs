import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { setImmediate } from 'node:timers/promises';

const source = fs.readFileSync(new URL('../web/transit.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../web/transit.html', import.meta.url), 'utf8');

test('a fast leaderboard project waits for station planning before replacing the draft', async () => {
    const station = Promise.withResolvers();
    const events = [];
    const stop = new Error('stop at first project mutation');
    const noop = () => {};
    const loader = source.slice(source.indexOf('async function loadSavedProject('),
        source.indexOf('// Check for ?project=ID'));
    const load = vm.runInNewContext(`(${loader})`, {
        window: { __stationContractReady: station.promise },
        projectLoadToken: 0, savedProjectId: null, project: { tracks: [] },
        loadingDiv: { classList: { add: noop, remove: noop } },
        setStatusMessage: noop, updateLeaderboardNavLink: noop,
        refreshChainageButtons: noop, scheduleTrackProblemOutlines: noop,
        API_BASE_URL: '',
        fetch: async () => ({ ok: true, json: async () => ({ project_data: {} }) }),
        normalizeSavedProjectData(data) { events.push('validated'); return data; },
        clearExistingProject() { events.push('clear'); throw stop; },
        console: { error(error) { assert.equal(error, stop); } },
    });
    const loading = load(3);
    await setImmediate();
    assert.deepEqual(events, ['validated']);
    station.resolve();
    await loading;
    assert.deepEqual(events, ['validated', 'clear']);
});

test('planner wires portable project actions before runtime and preserves corridor fields', () => {
    assert.match(html, /corridor-format\.js/);
    assert.match(html, /id="exportProject"/);
    assert.match(html, /id="importProject"/);
    assert.match(source, /normalizeSavedProjectData\(view\); \/\/ validate before touching/);
    assert.match(source, /corridorSource: project\.corridorSource/);
    assert.match(source, /corridorContext: track\.corridorContext/);
    assert.match(source, /clearExistingProject\(\);\n        if \(!saved\)/);
});

test('saved hydration defers profile solving and passes full track records to runtime', () => {
    assert.match(source, /createRuntimeTrack\(\n                trackData\.gauge,[\s\S]*?trackData,\n                \{ deferVerticalProfile: true \}/);
    assert.match(source, /adoptSavedProfilePins\(track, trackData\.verticalProfile\)/);
    assert.match(source, /corridorContext: savedElectrification\?\.corridorContext/);
});

test('portable import does not require service lines', () => {
    assert.match(source, /const view = window\.__corridorFormat\.importProject\(documentData\)/);
    assert.match(source, /loadSavedProject\(null, data, \{ imported: true \}\)/);
    assert.match(source, /if \(options.imported\) \{[\s\S]*?markProjectDirty\(\);[\s\S]*?return;/);
});
