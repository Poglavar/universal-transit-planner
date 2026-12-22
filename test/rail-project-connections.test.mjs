import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const connectionsSource = await readFile(new URL('../web/rail-project-connections.js', import.meta.url), 'utf8');
const trackCurveSource = await readFile(new URL('../web/track-curve.js', import.meta.url), 'utf8');
const i18nSource = await readFile(new URL('../web/i18n.js', import.meta.url), 'utf8');

function loadConnections() {
    const module = { exports: {} };
    vm.runInNewContext(connectionsSource, { module, globalThis: {}, URL });
    return module.exports;
}

function loadTrackCurve() {
    const module = { exports: {} };
    vm.runInNewContext(trackCurveSource, { module, globalThis: {} });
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
const trackCurve = loadTrackCurve();

function offsetLatLng(lat, lng, dxM, dyM) {
    const dLat = (dyM / 6371000) * 180 / Math.PI;
    const dLng = (dxM / (6371000 * Math.cos(lat * Math.PI / 180))) * 180 / Math.PI;
    return [lat + dLat, lng + dLng];
}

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

test('nearestReferenceSnap handles tram features without numeric projectId and formats tram labels', () => {
    const en = loadI18n('en');
    const hr = loadI18n('hr');
    const tramFeatures = [{
        type: 'Feature',
        properties: {
            osmId: '29058347',
            gauge: 'g1000',
            referenceKind: 'tram',
            name: 'Avenija Dubrovnik',
            ref: null,
        },
        geometry: {
            type: 'LineString',
            coordinates: [
                [15.0, 45.0],
                [15.01, 45.0],
            ],
        },
    }];
    const project = ([lng, lat]) => ({ x: (lng - 15.0) * 10000, y: (lat - 45.0) * 10000 });
    const snap = api.nearestReferenceSnap(tramFeatures, { x: 50, y: 5 }, project, { gauge: 'g1000', maxDistancePx: 30 });
    assert.ok(snap);
    assert.equal(snap.referenceKind, 'tram');
    assert.equal(snap.osmId, '29058347');
    assert.equal(snap.projectId, null);
    assert.equal(snap.lineIndex, null);
    assert.equal(api.formatReferenceSnapLabel(snap, hr.t), 'Spoj na tramvaj (Avenija Dubrovnik)');
    assert.equal(api.formatReferenceSnapLabel(snap, en.t), 'Connect to tram (Avenija Dubrovnik)');
    assert.equal(api.formatReferenceSnapLabel({ referenceKind: 'tram' }, hr.t), 'Spoj na postojeći tramvaj');
    assert.equal(api.formatReferenceSnapLabel({ referenceKind: 'tram' }, en.t), 'Connect to existing tram');
});

test('computeConnectionTurnout generates TrackCurve-valid fillets for 1000 mm tram and 1435 mm rail and rejects tight approaches', () => {
    const baseLat = 45.0;
    const baseLng = 15.0;
    const west = offsetLatLng(baseLat, baseLng, -300, 0);
    const east = offsetLatLng(baseLat, baseLng, 300, 0);
    const makeFeature = (gauge, referenceKind, start, end) => ({
        type: 'Feature',
        properties: {
            gauge,
            referenceKind,
            chainagesM: [0, 600],
        },
        geometry: {
            type: 'LineString',
            coordinates: [[start[1], start[0]], [end[1], end[0]]],
        },
    });
    const makeSnap = (feature, lat = baseLat, lng = baseLng, t = 0.5) => ({
        lat,
        lng,
        t,
        segmentIndex: 0,
        trackChainageM: 300,
        gauge: feature.properties.gauge,
        referenceKind: feature.properties.referenceKind,
        feature,
    });

    const tramFeature = makeFeature('g1000', 'tram', west, east);
    const tramSnap = makeSnap(tramFeature);

    // 1. Nearly parallel approach (2°) needs no fillet.
    const shallowPrev = offsetLatLng(baseLat, baseLng, -60, -2);
    const shallow = api.computeConnectionTurnout(shallowPrev, tramSnap, 'g1000');
    assert.equal(shallow.ok, true);
    assert.equal(shallow.needsFillet, false);
    assert.equal(shallow.tangentTargetLatLng, null);

    // 2. 90° tram approach from 45 m south fits R = 26.4 m and passes TrackCurve with 0 violations.
    const tramPrevOk = offsetLatLng(baseLat, baseLng, 0, -45);
    const tramOk = api.computeConnectionTurnout(tramPrevOk, tramSnap, 'g1000');
    assert.equal(tramOk.ok, true);
    assert.equal(tramOk.needsFillet, true);
    assert.ok(tramOk.tangentTargetLatLng);
    assert.ok(tramOk.previewArcLatLngs.length >= 5);
    const tramPlan = trackCurve.buildCurvePlan(
        [tramPrevOk, tramOk.cornerLatLng, tramOk.tangentTargetLatLng],
        trackCurve.centrelineMinRadiusM('g1000'),
    );
    assert.equal(tramPlan.violations.length, 0);

    // 3. 90° tram approach from 15 m south is too tight (< 26.4 m).
    const tramPrevTight = offsetLatLng(baseLat, baseLng, 0, -15);
    const tramTight = api.computeConnectionTurnout(tramPrevTight, tramSnap, 'g1000');
    assert.equal(tramTight.ok, false);
    assert.equal(tramTight.reason, 'short-incoming');
    assert.ok(tramTight.requiredLengthM >= 26);

    // 4. 30° rail approach from 60 m fits R = 101.7 m (required tangent ~27.3 m) and passes TrackCurve.
    const railFeature = makeFeature('g1435', 'rail', west, east);
    const railSnap = makeSnap(railFeature);
    const railPrevOk = offsetLatLng(baseLat, baseLng, -52, -30);
    const railOk = api.computeConnectionTurnout(railPrevOk, railSnap, 'g1435');
    assert.equal(railOk.ok, true);
    assert.equal(railOk.needsFillet, true);
    const railPlan = trackCurve.buildCurvePlan(
        [railPrevOk, railOk.cornerLatLng, railOk.tangentTargetLatLng],
        trackCurve.centrelineMinRadiusM('g1435'),
    );
    assert.equal(railPlan.violations.length, 0);

    // 5. 90° rail approach from 60 m is too tight (< 101.7 m).
    const railPrevTight = offsetLatLng(baseLat, baseLng, 0, -60);
    const railTight = api.computeConnectionTurnout(railPrevTight, railSnap, 'g1435');
    assert.equal(railTight.ok, false);
    assert.equal(railTight.reason, 'short-incoming');
    assert.ok(railTight.requiredLengthM >= 102);

    // 6. Target track ending 10 m past the snap point fails with short-target.
    const shortEnd = offsetLatLng(baseLat, baseLng, 10, 0);
    const shortTram = makeFeature('g1000', 'tram', west, shortEnd);
    const shortSnap = makeSnap(shortTram, baseLat, baseLng, 300 / 310);
    const shortTarget = api.computeConnectionTurnout(
        offsetLatLng(baseLat, baseLng, -5, -45),
        shortSnap,
        'g1000',
    );
    assert.equal(shortTarget.ok, false);
    assert.equal(shortTarget.reason, 'short-target');

    // 7. Split OSM tram ways chain seamlessly so the turnout fits across the way boundary.
    const splitContinuation = makeFeature('g1000', 'tram', shortEnd, east);
    const chained = api.computeConnectionTurnout(
        offsetLatLng(baseLat, baseLng, -5, -45),
        shortSnap,
        'g1000',
        { allFeatures: [shortTram, splitContinuation] },
    );
    assert.equal(chained.ok, true);
    assert.equal(chained.needsFillet, true);
    const chainedPlan = trackCurve.buildCurvePlan(
        [offsetLatLng(baseLat, baseLng, -5, -45), chained.cornerLatLng, chained.tangentTargetLatLng],
        trackCurve.centrelineMinRadiusM('g1000'),
    );
    assert.equal(chainedPlan.violations.length, 0);

    // 8. Accounts for tangent already consumed at prevLatLng by a prior bend.
    const priorBend = offsetLatLng(baseLat, baseLng, -40, -45);
    const withPriorTight = api.computeConnectionTurnout(tramPrevOk, tramSnap, 'g1000', {
        prevPointBeforePrev: priorBend,
    });
    // Both turns are 90° (each needs 26.4 m, total 52.8 m > 45 m leg) -> must reject!
    assert.equal(withPriorTight.ok, false);
    assert.equal(withPriorTight.reason, 'short-incoming');
});
