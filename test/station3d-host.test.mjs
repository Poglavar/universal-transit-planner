import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

async function commonJsApi(path) {
    const source = await readFile(new URL(path, import.meta.url), 'utf8');
    const module = { exports: {} };
    const context = vm.createContext({ module, URL, URLSearchParams, Promise, console });
    vm.runInContext(source, context, { filename: path });
    return module.exports;
}

test('planner configures Station3D without exposing campaigns', async () => {
    const adapter = await commonJsApi('../web/station3d-planner.js');
    const calls = [];
    const station3D = {
        configureWorld: value => calls.push(['world', value]),
        configureHost: value => calls.push(['host', value]),
    };
    adapter.configure(station3D, {
        apiBaseUrl: 'https://example.test/api',
        city: {
            id: 'example',
            name: 'Example City',
            bounds: { west: 1, south: 2, east: 3, north: 4 },
            attributions: [{ name: 'Example data' }],
            station3d: {
                worldProfile: { id: 'example-world', buildings: 'overture' },
                loadingScreen: {
                    logoUrl: 'city-pack/example-logo.svg',
                    logoAlt: 'Example Transit',
                    background: '#102030',
                    foreground: '#f8fafc',
                    accent: '#38bdf8',
                },
            },
        },
    });
    assert.equal(calls[0][1].id, 'transit-planner-example');
    assert.equal(calls[0][1].worldProfile.id, 'example-world');
    assert.equal(calls[1][1].name, 'Example City Transit Planner');
    assert.equal(calls[1][1].loadingScreen.logoUrl, 'city-pack/example-logo.svg');
    assert.equal(calls[1][1].loadingScreen.logoAlt, 'Example Transit');
    assert.equal(calls[1][1].loadingScreen.background, '#102030');
    assert.equal(calls[1][1].loadingScreen.foreground, '#f8fafc');
    assert.equal(calls[1][1].loadingScreen.accent, '#38bdf8');
    assert.equal(calls[1][1].campaigns, false);
    assert.deepEqual({ ...calls[1][1].loadingScreen }, {
        logoUrl: 'city-pack/example-logo.svg',
        logoAlt: 'Example Transit',
        background: '#102030',
        foreground: '#f8fafc',
        accent: '#38bdf8',
    });
});

test('default world profile selects the global terrain provider contract and lazy baked tiles', async () => {
    const adapter = await commonJsApi('../web/station3d-planner.js');
    assert.equal(adapter.DEFAULT_WORLD_PROFILE.terrain.source, 'copernicus-glo30');
    assert.equal(adapter.DEFAULT_WORLD_PROFILE.bakedTiles.manifestUrl, 'station3d/baked-city/manifest.json');
    assert.equal(adapter.DEFAULT_WORLD_PROFILE.bakedTiles.zoom, 16);
});

test('the planner parses routing only, under its own global', async () => {
    const links = await commonJsApi('../web/station3d-links.js');
    const link = links.parseSessionQuery('?st3d=walk&lat=45.8&lon=15.9&future=1&radio=1');
    assert.equal(link.mode, 'walk');
    assert.equal('plannedBuildings' in link, false, 'the engine reads its own session options');
    assert.equal('radio' in link, false);
    const source = await readFile(new URL('../web/station3d-links.js', import.meta.url), 'utf8');
    assert.match(source, /root\.__plannerSessionLinks = api;/);
    assert.doesNotMatch(source, /root\.__station3DLinks\s*=/, 'the engine sets __station3DLinks when it loads');
});

test('the walk deeplink passes the engine its own link options unnamed', async () => {
    const transit = await readFile(new URL('../web/transit.js', import.meta.url), 'utf8');
    const from = transit.indexOf('async function applyWalk3DLink');
    const to = transit.indexOf('function consensusApiBaseForWalkLink', from);
    assert.ok(from !== -1 && to !== -1, 'applyWalk3DLink is in transit.js');
    const body = transit.slice(from, to);
    assert.match(body, /station3D\.openWalk\(lat, lon, \{\s*(?:\/\/[^\n]*\n\s*)?\.\.\.station3D\.linkSessionOptions\(window\.location\.search\),/);
    assert.doesNotMatch(transit, /window\.__station3DLinks/, 'the planner reads its own parser only');
});

test('legacy explorer links hand off only when a deployment configures a host', async () => {
    const links = await commonJsApi('../web/station3d-links.js');
    const source = 'https://planner.example/?st3d=gta&lat=45.8&lon=15.9#view';
    assert.equal(links.legacyExplorerRedirect(source), null);
    assert.equal(
        links.legacyExplorerRedirect(source, { baseUrl: '/explore/' }),
        'https://planner.example/explore/?st3d=gta&lat=45.8&lon=15.9#view',
    );
    assert.equal(
        links.legacyExplorerRedirect('https://planner.example/?st3d=walk', { baseUrl: '/explore/' }),
        null,
    );
});

test('the engine looks for its own files beside the planner\'s, also where <base> moves them', async () => {
    const source = await readFile(new URL('../web/station3d-planner.js', import.meta.url), 'utf8');
    const window = {
        location: { href: 'https://planner.example/transit/?st3d=walk' },
        document: { baseURI: 'https://planner.example/transit/files/' },
        addEventListener() {},
    };
    new Function('window', 'module', source)(window, undefined);
    assert.equal(window.__station3DAssetConfig.rootUrl, 'https://planner.example/transit/files/vendor/station3d/');
});
