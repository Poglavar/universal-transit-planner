// Which 3D viewer a proposal opens in, and at what address: the planner picks from the
// city's list by where the proposal lies (web/relief-viewer-link.js).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

// The page loads it as a classic script; here it runs the same way, with a `module` to fill.
const source = await readFile(new URL('../web/relief-viewer-link.js', import.meta.url), 'utf8');
const loaded = { exports: {} };
vm.runInNewContext(source, { module: loaded });
const link = loaded.exports;
// Lists made inside that script belong to its own world; compared here by content.
const plain = value => JSON.parse(JSON.stringify(value));
const zagreb = JSON.parse(await readFile(new URL('../config/cities/zagreb.json', import.meta.url), 'utf8'));

const CITY_MAP = { id: 'city-map', path: '/zgrade/3d', localUrl: 'http://localhost:8099/3d', bounds: { west: 15.72, south: 45.62, east: 16.28, north: 46.02 } };
const RELIEF = { id: 'relief', path: '/reljef', localUrl: 'http://localhost:8093', embedQuery: 'basemap=osm' };
const VIEWERS = [CITY_MAP, RELIEF];
const DEPLOYED = { hostname: 'zagreb.lol', origin: 'https://zagreb.lol' };
const LOCAL = { hostname: 'localhost', origin: 'http://localhost:8091' };

test('a proposal wholly inside the city map opens there, any other in the relief viewer', () => {
    const inside = [[45.81, 15.98], [45.73, 16.02]];
    assert.equal(link.pickViewer(VIEWERS, inside), CITY_MAP);
    // One corner past the eastern edge is enough.
    assert.equal(link.pickViewer(VIEWERS, [...inside, [45.81, 16.29]]), RELIEF);
    assert.equal(link.pickViewer(VIEWERS, [[45.33, 14.44]]), RELIEF);
    // The edge itself still belongs to the area.
    assert.equal(link.pickViewer(VIEWERS, [[46.02, 15.72]]), CITY_MAP);
});

test('the order of the list is the order of preference, and no list means no viewer', () => {
    assert.equal(link.pickViewer([RELIEF, CITY_MAP], [[45.81, 15.98]]), RELIEF);
    assert.equal(link.pickViewer([CITY_MAP], [[45.33, 14.44]]), null);
    assert.equal(link.pickViewer([], [[45.81, 15.98]]), null);
    assert.equal(link.pickViewer(undefined, [[45.81, 15.98]]), null);
});

test('a proposal is where its track corners and its stations are', () => {
    const project = {
        tracks: [{ latlngs: [[45.8, 15.9], [45.81, 15.95]] }, { latlngs: [[45.7, 16.0]] }, {}],
        stations: [{ latlng: [45.9, 16.4] }, { latlng: null }, { latlng: [null, 16] }, {}],
    };
    assert.deepEqual(plain(link.projectPoints(project)), [[45.8, 15.9], [45.81, 15.95], [45.7, 16.0], [45.9, 16.4]]);
    // The station alone lies outside the city map, which is enough to leave it.
    assert.equal(link.pickViewer(VIEWERS, link.projectPoints(project)), RELIEF);
    assert.deepEqual(plain(link.projectPoints(null)), []);
    assert.deepEqual(plain(link.projectPoints({})), []);
});

test('a missing coordinate is not a place: null is skipped, never read as zero', () => {
    const points = link.projectPoints({ tracks: [{ latlngs: [[null, null], [45.8, 15.9], ['45.8', 15.9], [NaN, 15.9]] }] });
    assert.deepEqual(plain(points), [[45.8, 15.9]]);
});

test('a viewer is a path from the site root when deployed and its own server in development', () => {
    assert.equal(link.viewerBaseUrl(CITY_MAP, DEPLOYED), 'https://zagreb.lol/zgrade/3d');
    assert.equal(link.viewerBaseUrl(RELIEF, DEPLOYED), 'https://zagreb.lol/reljef');
    assert.equal(link.viewerBaseUrl(CITY_MAP, LOCAL), 'http://localhost:8099/3d');
    assert.equal(link.viewerBaseUrl(RELIEF, { hostname: '127.0.0.1', origin: 'http://127.0.0.1:8091' }), 'http://localhost:8093');
    assert.equal(link.viewerBaseUrl({ id: 'x', path: '/pregled/' }, DEPLOYED), 'https://zagreb.lol/pregled');
    assert.equal(link.viewerBaseUrl(null, DEPLOYED), '');
    // Without a development address there is nothing to open from a local page.
    assert.equal(link.viewerBaseUrl({ id: 'x', path: '/pregled' }, LOCAL), '');
});

test('the link names the saved proposal and carries no camera', () => {
    const base = link.viewerBaseUrl(CITY_MAP, DEPLOYED);
    assert.equal(link.reliefViewerUrl(base, 77), 'https://zagreb.lol/zgrade/3d/?projekt=77');
    assert.equal(link.reliefViewerUrl(base, [140, 133, 140]), 'https://zagreb.lol/zgrade/3d/?projekti=140,133');
    assert.equal(link.reliefViewerUrl(base, null), '');
    assert.equal(link.reliefViewerUrl(base, 0), '');
    assert.equal(link.reliefViewerUrl('', 77), '');
    assert.deepEqual(plain(link.normalizeProjectIds([7, '8', 7, 0, -1, 1.5, null, 'x'])), [7, 8]);
});

test('the embedded address asks for the viewer alone, with what the city adds', () => {
    assert.equal(link.viewerEmbedUrl('https://zagreb.lol/zgrade/3d', CITY_MAP), 'https://zagreb.lol/zgrade/3d/?embed=1');
    assert.equal(link.viewerEmbedUrl('http://localhost:8093/', RELIEF), 'http://localhost:8093/?embed=1&basemap=osm');
    assert.equal(link.viewerEmbedUrl('', RELIEF), '');
});

test('Zagreb lists its 3D city map before the relief viewer, which covers everything', () => {
    const [first, last] = zagreb.proposalViewers;
    assert.equal(zagreb.proposalViewers.length, 2);
    assert.equal(link.viewerBaseUrl(first, DEPLOYED), 'https://zagreb.lol/zgrade/3d');
    assert.equal(link.viewerBaseUrl(last, DEPLOYED), 'https://zagreb.lol/reljef');
    assert.equal(last.bounds, undefined);
    // Trg bana Jelačića is in the city map; Rijeka is not.
    assert.equal(link.pickViewer(zagreb.proposalViewers, [[45.8131, 15.9772]]), first);
    assert.equal(link.pickViewer(zagreb.proposalViewers, [[45.8131, 15.9772], [45.327, 14.442]]), last);
});
