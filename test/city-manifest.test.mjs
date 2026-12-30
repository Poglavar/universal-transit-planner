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

test('a city names its 3D viewers by id in priority order, and its country as an ISO code', () => {
    assert.equal(zagreb.country, 'HR');
    assert.deepEqual(zagreb.providers.proposalViewers, ['zagreb-city-map', 'hr-reljef']);
    assert.equal(example.providers.proposalViewers, undefined);
    const broken = (change) => {
        const invalid = structuredClone(zagreb);
        change(invalid);
        return validateCityManifest(invalid).join('\n');
    };
    assert.equal(broken(city => { city.providers.proposalViewers = []; }), '');
    assert.match(broken(city => { city.country = 'hr'; }), /country must be a two-letter ISO 3166-1 code/);
    assert.match(broken(city => { city.country = 'HRV'; }), /country must be a two-letter ISO 3166-1 code/);
    assert.match(broken(city => { city.providers.proposalViewers = 'hr-reljef'; }), /providers\.proposalViewers must be a list of viewer ids/);
    assert.match(broken(city => { city.providers.proposalViewers = [{ id: 'hr-reljef' }]; }), /providers\.proposalViewers must be a list of viewer ids/);
    assert.match(broken(city => { city.providers.proposalViewers = ['hr-reljef', 'hr-reljef']; }), /lists a viewer twice/);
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

test('station parcel statistics require an explicit provider', () => {
    assert.equal(example.features.stationParcels, false);
    assert.equal(zagreb.features.stationParcels, true);
    const invalid = structuredClone(zagreb);
    delete invalid.providers.stationParcels;
    assert.match(validateCityManifest(invalid).join('\n'), /features.stationParcels requires/);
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

test('the optional UGT destination must use HTTPS', () => {
    const invalid = structuredClone(example);
    invalid.providers.ugtUrl = 'http://map.test/';
    invalid.providers.ugtApiUrl = 'http://api.test/';
    invalid.providers.landPricesUrl = 'http://prices.test/';
    invalid.providers.account = { statusUrl: 'https://city.test/me', pageUrl: '/account/' };
    const errors = validateCityManifest(invalid);
    assert.ok(errors.some(error => error.includes('providers.ugtUrl')));
    assert.ok(errors.some(error => error.includes('providers.ugtApiUrl')));
    assert.ok(errors.some(error => error.includes('providers.landPricesUrl')));
    assert.deepEqual(errors.filter(error => error.includes('providers.account')), ['providers.account.pageUrl must be an HTTPS URL']);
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

test('floor plans are asked for below the planner API, and the radio is an https stream', () => {
    assert.deepEqual(validateCityManifest(structuredClone(zagreb), 'zagreb'), []);
    assert.equal(zagreb.station3d.worldProfile.radio.name, 'Radio Sljeme');
    const withoutBuildingEndpoint = structuredClone(zagreb);
    delete withoutBuildingEndpoint.station3d.worldProfile.buildingInteriors.buildingEndpoint;
    assert.deepEqual(validateCityManifest(withoutBuildingEndpoint, 'zagreb'), []);
    const rejected = (mutate, field) => {
        const invalid = structuredClone(zagreb);
        mutate(invalid.station3d.worldProfile);
        return validateCityManifest(invalid, 'zagreb').some(error => error.includes(field));
    };
    for (const endpoint of ['https://elsewhere.example/{objectId}', '/building-by-object/{objectId}/interior',
        '../{objectId}', 'building-by-object/interior', 'a/{objectId}/{objectId}', undefined]) {
        assert.ok(rejected(profile => { profile.buildingInteriors.endpoint = endpoint; }, 'buildingInteriors.endpoint'),
            `endpoint ${JSON.stringify(endpoint)} must be rejected`);
    }
    assert.ok(rejected(profile => { profile.buildingInteriors.buildingEndpoint = 'building/{objectId}/interior'; },
        'buildingInteriors.buildingEndpoint'));
    for (const url of ['http://example.test/live.mp3', 'live.mp3', '', undefined]) {
        assert.ok(rejected(profile => { profile.radio.url = url; }, 'radio.url'), `radio url ${JSON.stringify(url)} must be rejected`);
    }
    assert.ok(rejected(profile => { profile.radio.name = ' '; }, 'radio.name'));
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

test('the four-step ridership model needs to know how the city travels today', () => {
    const broken = (change) => {
        const city = structuredClone(zagreb);
        change(city.demand);
        return validateCityManifest(city).join('\n');
    };
    assert.match(broken(demand => { delete demand.today; }), /four-step needs demand\.today/);
    assert.equal(broken(demand => { demand.model = 'reach'; delete demand.today; }), '');
    assert.match(broken(demand => { demand.model = 'five-step'; }), /demand\.model must be one of/);
    assert.match(broken(demand => { demand.today.shares.car = 0.9; }), /demand\.today\.shares/);
    assert.match(broken(demand => { demand.today.boardingsPerYear = 0; }), /boardingsPerYear/);
});

test('local terrain configuration declares source identity', () => {
    assert.deepEqual(zagreb.providers.terrain, ['best-available', 'dgu-dtm-20m']);
    assert.equal(zagreb.station3d.worldProfile.terrain.source, 'dgu-dtm-20m');
    assert.equal(zagreb.station3d.worldProfile.terrain.detail.source, 'best-available');
    assert.equal(zagreb.station3d.loadingScreen.logoUrl, 'city-pack/zagreb-3d-logo.svg');
    assert.ok(zagreb.attributions.some(attribution => attribution.name === 'Državna geodetska uprava'));
});

test('every city says what things cost there', () => {
    assert.deepEqual(validateCityManifest(example), []);
    const { budget, ...without } = example;
    assert.match(validateCityManifest(without).join('\n'), /budget\.trainHourEur/);
    assert.match(validateCityManifest({ ...example, budget: { ...budget, trainEur: { g1000: 1 } } }).join('\n'), /budget\.trainEur must be 0 or more for g1000, g1435 and monorail/);
});
