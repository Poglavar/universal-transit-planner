import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../web/transit.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../web/transit.html', import.meta.url), 'utf8');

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
