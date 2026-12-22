import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const connectionsSource = await readFile(new URL('../web/rail-project-connections.js', import.meta.url), 'utf8');
const i18nSource = await readFile(new URL('../web/i18n.js', import.meta.url), 'utf8');

function loadConnections() {
    const module = { exports: {} };
    vm.runInNewContext(connectionsSource, { module, globalThis: {}, URL });
    return module.exports;
}

function loadI18n(language) {
    const module = { exports: {} };
    vm.runInNewContext(i18nSource, {
        module,
        window: { location: { search: `?lang=${language}` } },
        URL,
        URLSearchParams,
    });
    return module.exports;
}

const api = loadConnections();

test('removePendingIntent drops only the matching track endpoint and preserves others', () => {
    const initial = [
        { sourceTrackId: 1, sourceEndpoint: 'start', target: { ref: 'M101' } },
        { sourceTrackId: 1, sourceEndpoint: 'end', target: { ref: 'M202' } },
        { sourceTrackId: 2, sourceEndpoint: 'end', target: { ref: 'M202' } },
    ];
    assert.equal(api.hasPendingIntent(initial, 1, 'end'), true);
    assert.equal(api.hasPendingIntent(initial, 2, 'start'), false);

    const after = api.removePendingIntent(initial, 1, 'end');
    assert.equal(api.hasPendingIntent(after, 1, 'end'), false);
    assert.deepEqual(
        after.map(intent => `${intent.sourceTrackId}:${intent.sourceEndpoint}`),
        ['1:start', '2:end'],
    );
});

test('upsertPendingIntent replaces an existing intent on the same endpoint', () => {
    const initial = [
        { sourceTrackId: 1, sourceEndpoint: 'end', target: { ref: 'M101' } },
    ];
    const updated = api.upsertPendingIntent(initial, {
        sourceTrackId: 1,
        sourceEndpoint: 'end',
        target: { ref: 'M202' },
    });
    assert.equal(updated.length, 1);
    assert.equal(updated[0].target.ref, 'M202');
});

test('formatReferenceSnapLabel prefers ref, then name, then projectName, then generic fallback', () => {
    const en = loadI18n('en');
    const hr = loadI18n('hr');

    assert.equal(
        api.formatReferenceSnapLabel({ ref: 'M202', name: 'Main South', projectName: 'Corridor 2' }, en.t),
        'Connect to M202',
    );
    assert.equal(
        api.formatReferenceSnapLabel({ ref: 'M202', name: 'Main South', projectName: 'Corridor 2' }, hr.t),
        'Spoj na M202',
    );
    assert.equal(
        api.formatReferenceSnapLabel({ ref: '  ', name: 'Main South', projectName: 'Corridor 2' }, en.t),
        'Connect to Main South',
    );
    assert.equal(
        api.formatReferenceSnapLabel({ ref: null, name: '', projectName: 'Corridor 2' }, hr.t),
        'Spoj na Corridor 2',
    );
    assert.equal(
        api.formatReferenceSnapLabel({ ref: null, name: null, projectName: null }, en.t),
        'Connect to existing railway',
    );
    assert.equal(
        api.formatReferenceSnapLabel({ ref: null, name: null, projectName: null }, hr.t),
        'Spoj na postojeću prugu',
    );
});

test('nearestReferenceSnap filters by gauge and respects maxDistancePx', () => {
    const features = [{
        type: 'Feature',
        properties: {
            projectId: 9,
            projectName: 'Main Line',
            lineIndex: 0,
            trackIndex: 0,
            gauge: 'g1435',
            ref: 'M202',
            name: 'South Main Line',
            chainagesM: [0, 1000],
        },
        geometry: {
            type: 'LineString',
            coordinates: [
                [15.0, 45.0, 110],
                [15.01, 45.0, 112],
            ],
        },
    }];
    const project = ([lng, lat]) => ({ x: (lng - 15.0) * 10000, y: (lat - 45.0) * 10000 });

    const matched = api.nearestReferenceSnap(features, { x: 50, y: 12 }, project, { gauge: 'g1435', maxDistancePx: 30 });
    assert.ok(matched);
    assert.equal(matched.ref, 'M202');
    assert.equal(Math.round(matched.trackChainageM), 500);

    const wrongGauge = api.nearestReferenceSnap(features, { x: 50, y: 12 }, project, { gauge: 'g1000', maxDistancePx: 30 });
    assert.equal(wrongGauge, null);

    const tooFar = api.nearestReferenceSnap(features, { x: 50, y: 45 }, project, { gauge: 'g1435', maxDistancePx: 30 });
    assert.equal(tooFar, null);
});
