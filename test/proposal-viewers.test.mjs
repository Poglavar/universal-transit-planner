// The catalog of 3D viewers (config/proposal-viewers.json) and how a city's viewers are chosen
// from it: the city's own priority list, else its country's defaults, else none
// (scripts/lib/proposal-viewers.mjs).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { resolveProposalViewers, validateViewerCatalog } from '../scripts/lib/proposal-viewers.mjs';

const readJson = async path => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), 'utf8'));
const [catalog, zagreb, example] = await Promise.all([
    readJson('config/proposal-viewers.json'),
    readJson('config/cities/zagreb.json'),
    readJson('config/cities/example.json'),
]);
const ids = viewers => viewers.map(viewer => viewer.id);

test('the checked-in catalog is valid', () => {
    assert.deepEqual(validateViewerCatalog(catalog), []);
});

test('a catalog entry needs a name, a known contract, safe addresses and an ordered area', () => {
    const broken = (change) => {
        const invalid = structuredClone(catalog);
        change(invalid.viewers);
        return validateViewerCatalog(invalid).join('\n');
    };
    assert.match(broken(viewers => { viewers[0].path = 'https://example.org/3d'; }), /viewers\[0\]\.path/);
    assert.match(broken(viewers => { viewers[0].path = '//example.org/3d'; }), /viewers\[0\]\.path/);
    assert.match(broken(viewers => { viewers[0].path = '/zgrade/../3d'; }), /viewers\[0\]\.path/);
    assert.match(broken(viewers => { delete viewers[1].path; }), /viewers\[1\]\.path/);
    assert.match(broken(viewers => { viewers[0].localUrl = 'https://example.org/3d'; }), /viewers\[0\]\.localUrl/);
    assert.match(broken(viewers => { viewers[1].embedQuery = 'basemap=osm#x'; }), /viewers\[1\]\.embedQuery/);
    assert.match(broken(viewers => { viewers[0].bounds.west = 17; }), /viewers\[0\]\.bounds/);
    assert.match(broken(viewers => { viewers[0].bounds.north = null; }), /viewers\[0\]\.bounds/);
    assert.match(broken(viewers => { viewers[1].id = viewers[0].id; }), /viewers\[1\]\.id zagreb-city-map is listed twice/);
    assert.match(broken(viewers => { viewers[0] = 'reljef'; }), /viewers\[0\] must be an object/);
    assert.match(broken(viewers => { viewers[0].adapter = 'iframe-anything'; }), /viewers\[0\]\.adapter must be one of planner-embed-v1/);
    assert.match(broken(viewers => { delete viewers[0].label.en; }), /viewers\[0\]\.label must name the viewer at least in English/);
    assert.match(broken(viewers => { viewers[0].label.hr = ''; }), /viewers\[0\]\.label\.hr/);
    assert.match(broken(viewers => { viewers[1].defaultForCountries = ['Croatia']; }), /viewers\[1\]\.defaultForCountries/);
    assert.deepEqual(validateViewerCatalog({ viewers: 'none' }), ['viewers must be an array']);
});

test('Zagreb uses its own list: the city map first, the relief viewer behind it', () => {
    const viewers = resolveProposalViewers(zagreb, catalog);
    assert.deepEqual(ids(viewers), ['zagreb-city-map', 'hr-reljef']);
    assert.deepEqual(viewers[0].label, { hr: 'Grad u 3D', en: '3D city' });
    // The page gets what it uses to pick and open a viewer, not the catalog's country defaults.
    assert.equal('defaultForCountries' in viewers[1], false);
});

test('a city without a list gets its country\'s default viewers; an empty list or no country gets none', () => {
    const croatianCity = { id: 'split', country: 'HR', providers: {} };
    assert.deepEqual(ids(resolveProposalViewers(croatianCity, catalog)), ['hr-reljef']);
    assert.deepEqual(ids(resolveProposalViewers({ ...croatianCity, providers: { proposalViewers: [] } }, catalog)), []);
    assert.deepEqual(ids(resolveProposalViewers({ id: 'nowhere', providers: {} }, catalog)), []);
    assert.equal(example.country, 'DE');
    assert.deepEqual(ids(resolveProposalViewers(example, catalog)), []);
});

test('a city cannot name a viewer the catalog does not describe', () => {
    assert.throws(
        () => resolveProposalViewers({ providers: { proposalViewers: ['zagreb-city-map', 'berlin-3d'] } }, catalog),
        /providers\.proposalViewers names berlin-3d, which config\/proposal-viewers\.json does not list/,
    );
});
