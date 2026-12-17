import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { validateCityManifest } from '../scripts/lib/city-manifest.mjs';

async function readManifest(id) {
    return JSON.parse(await readFile(new URL(`../config/cities/${id}.json`, import.meta.url), 'utf8'));
}

const [zagreb, example] = await Promise.all([
    readManifest('zagreb'),
    readManifest('example'),
]);

test('checked-in city manifests satisfy the runtime contract', () => {
    assert.deepEqual(validateCityManifest(zagreb, 'zagreb'), []);
    assert.deepEqual(validateCityManifest(example, 'example'), []);
});

test('3D viewers of a proposal are listed with safe addresses and an ordered area', () => {
    assert.equal(example.proposalViewers, undefined);
    assert.deepEqual(zagreb.proposalViewers.map(viewer => viewer.id), ['city-map']);
    // The rules about a list need two viewers: Zagreb's, then one without an
    // area, as another city might list after its own map.
    const broken = (change) => {
        const invalid = structuredClone(zagreb);
        invalid.proposalViewers.push({ id: 'relief', path: '/reljef', localUrl: 'http://localhost:8093', embedQuery: 'basemap=osm' });
        change(invalid.proposalViewers);
        return validateCityManifest(invalid).join('\n');
    };
    assert.equal(broken(() => {}), '');
    assert.match(broken(viewers => { viewers[0].path = 'https://example.org/3d'; }), /proposalViewers\[0\]\.path/);
    assert.match(broken(viewers => { viewers[0].path = '//example.org/3d'; }), /proposalViewers\[0\]\.path/);
    assert.match(broken(viewers => { viewers[0].path = '/zgrade/../3d'; }), /proposalViewers\[0\]\.path/);
    assert.match(broken(viewers => { delete viewers[1].path; }), /proposalViewers\[1\]\.path/);
    assert.match(broken(viewers => { viewers[0].localUrl = 'https://example.org/3d'; }), /proposalViewers\[0\]\.localUrl/);
    assert.match(broken(viewers => { viewers[1].embedQuery = 'basemap=osm#x'; }), /proposalViewers\[1\]\.embedQuery/);
    assert.match(broken(viewers => { viewers[0].bounds.west = 17; }), /proposalViewers\[0\]\.bounds/);
    assert.match(broken(viewers => { viewers[0].bounds.north = null; }), /proposalViewers\[0\]\.bounds/);
    assert.match(broken(viewers => { viewers[1].id = 'city-map'; }), /proposalViewers\[1\]\.id city-map is listed twice/);
    assert.match(broken(viewers => { viewers[0] = 'reljef'; }), /proposalViewers\[0\] must be an object/);
    const notAList = structuredClone(zagreb);
    notAList.proposalViewers = { relief: '/reljef' };
    assert.match(validateCityManifest(notAList).join('\n'), /proposalViewers must be an array/);
});

test('provider attribution records require a name', () => {
    const invalid = structuredClone(example);
    invalid.attributions = [{}];
    assert.match(validateCityManifest(invalid).join('\n'), /attributions\[0\]\.name/);
});

test('portable example city enables the implemented Copernicus profile provider', () => {
    assert.equal(example.locale, 'en');
    assert.deepEqual(example.providers.terrain, ['copernicus-glo30']);
    assert.equal(example.providers.apiBaseUrl, '/api');
    assert.equal(example.features.terrain, true);
    assert.equal(example.features.terrainTiles, false);
    assert.equal(example.terrainReference.verticalReference, 'EPSG:3855 (EGM2008)');
    assert.equal(example.terrainReference.surfaceType, 'surface');
    assert.deepEqual(
        Object.entries(example.providerOperations.terrain)
            .filter(([, enabled]) => enabled)
            .map(([operation]) => operation),
        ['metadata', 'coverage', 'point', 'profile', 'grid'],
    );
    assert.ok(Object.entries(example.features)
        .filter(([feature]) => feature !== 'terrain')
        .every(([, value]) => value === false));
    assert.doesNotMatch(JSON.stringify(example), /zagreb|dgu/i);
});

test('enabled capabilities require a backing provider or dataset', () => {
    const invalid = structuredClone(example);
    invalid.features.terrain = true;
    delete invalid.providers.terrain;
    assert.ok(validateCityManifest(invalid, 'example').some(error => (
        error.includes('features.terrain requires')
    )));
});

test('terrain capability requires the complete provider operation contract', () => {
    const invalid = structuredClone(example);
    invalid.providerOperations.terrain.grid = false;
    assert.ok(validateCityManifest(invalid, 'example').some(error => (
        error.includes('providerOperations.terrain.grid')
    )));

    const invalidTiles = structuredClone(example);
    invalidTiles.features.terrainTiles = true;
    assert.ok(validateCityManifest(invalidTiles, 'example').some(error => (
        error.includes('providerOperations.terrain.tiles')
    )));

    const invalidReference = structuredClone(example);
    delete invalidReference.terrainReference.revision;
    assert.ok(validateCityManifest(invalidReference, 'example').some(error => (
        error.includes('terrainReference.revision')
    )));
});

test('campaign capability cannot be enabled', () => {
    const invalid = structuredClone(example);
    invalid.features.campaigns = true;
    assert.ok(validateCityManifest(invalid).some(error => error.includes('campaigns must be false')));
});

test('city-pack script phases accept only safe relative JavaScript paths', () => {
    const invalid = structuredClone(example);
    invalid.cityPack = { prePlanner: ['../private.js'] };
    assert.ok(validateCityManifest(invalid).some(error => error.includes('safe relative')));

    const valid = structuredClone(example);
    valid.cityPack = { prePlanner: ['registry.js'], simulation: ['sim/tram.js'] };
    assert.deepEqual(validateCityManifest(valid, 'example'), []);
});

test('city-pack public assets stay inside the pack and output roots', () => {
    const valid = structuredClone(example);
    valid.cityPack = {
        publicAssets: [{ source: 'object-browser/index.html', target: 'objects.html' }],
    };
    assert.deepEqual(validateCityManifest(valid, 'example'), []);

    const invalid = structuredClone(valid);
    invalid.cityPack.publicAssets[0].source = '../private.txt';
    assert.ok(validateCityManifest(invalid).some(error => error.includes('safe source and target')));
});

test('optional companion tool paths cannot escape the selected build', () => {
    const invalid = structuredClone(zagreb);
    invalid.objectBrowser.path = '../objekti.html';
    assert.ok(validateCityManifest(invalid).some(error => error.includes('objectBrowser.path')));
});

test('Station3D loading branding uses a local city-pack asset', () => {
    const valid = structuredClone(zagreb);
    assert.deepEqual(validateCityManifest(valid, 'zagreb'), []);

    const invalid = structuredClone(zagreb);
    invalid.station3d.loadingScreen.logoUrl = '../private-logo.svg';
    assert.ok(validateCityManifest(invalid, 'zagreb').some(error => (
        error.includes('station3d.loadingScreen.logoUrl')
    )));
});

test('planned buildings are requested from a path below the planner API', () => {
    assert.deepEqual(zagreb.station3d.worldProfile.plannedBuildings, {
        endpoint: 'veleprojekti/future-buildings',
        radiusM: 1500,
    });
    assert.ok(zagreb.attributions.some(attribution => attribution.url === 'https://ispu.mgipu.hr/'));

    const withoutRadius = structuredClone(zagreb);
    delete withoutRadius.station3d.worldProfile.plannedBuildings.radiusM;
    assert.deepEqual(validateCityManifest(withoutRadius, 'zagreb'), []);

    for (const endpoint of ['https://elsewhere.example/buildings', '/veleprojekti/future-buildings', '../future-buildings', '', undefined]) {
        const invalid = structuredClone(zagreb);
        invalid.station3d.worldProfile.plannedBuildings.endpoint = endpoint;
        assert.ok(validateCityManifest(invalid, 'zagreb').some(error => (
            error.includes('station3d.worldProfile.plannedBuildings.endpoint')
        )), `endpoint ${JSON.stringify(endpoint)} must be rejected`);
    }
    for (const radiusM of [0, -200, '1500', null, Number.NaN]) {
        const invalid = structuredClone(zagreb);
        invalid.station3d.worldProfile.plannedBuildings.radiusM = radiusM;
        assert.ok(validateCityManifest(invalid, 'zagreb').some(error => (
            error.includes('station3d.worldProfile.plannedBuildings.radiusM')
        )), `radiusM ${String(radiusM)} must be rejected`);
    }
    const notAnObject = structuredClone(zagreb);
    notAnObject.station3d.worldProfile.plannedBuildings = 'veleprojekti/future-buildings';
    assert.ok(validateCityManifest(notAnObject, 'zagreb').some(error => (
        error.includes('station3d.worldProfile.plannedBuildings must be an object')
    )));
});

test('local terrain configuration declares source identity', () => {
    assert.deepEqual(zagreb.providers.terrain, ['best-available', 'dgu-dtm-20m']);
    assert.equal(zagreb.station3d.worldProfile.terrain.source, 'dgu-dtm-20m');
    assert.equal(zagreb.station3d.worldProfile.terrain.detail.source, 'best-available');
    assert.equal(zagreb.station3d.loadingScreen.logoUrl, 'city-pack/zagreb-prijevoz-logo.svg');
    assert.equal(
        zagreb.attributions.find(attribution => attribution.name === 'Državna geodetska uprava')?.license,
        'Use approved separately for this deployment',
    );
});
