import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function load(file) {
    const module = { exports: {} };
    vm.runInNewContext(readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8'), {
        module, globalThis: {}, URL, URLSearchParams,
    }, { filename: file });
    return module.exports;
}

const api = load('map-layers-url.js');
const plain = (value) => (value == null ? value : JSON.parse(JSON.stringify(value)));

test('formatMapLayersParam omits layers when state matches defaults', () => {
    assert.equal(api.formatMapLayersParam(api.DEFAULT_MAP_LAYERS), null);
    assert.equal(api.formatMapLayersParam({
        residents: false, jobs: false, developability: false, public: false, tram: false, rail: true, relief: false, distances: false, numbers: true,
    }), null);
});

test('formatMapLayersParam lists all active layers in canonical order when any layer differs', () => {
    assert.equal(api.formatMapLayersParam({
        ...api.DEFAULT_MAP_LAYERS,
        jobs: true,
    }), 'jobs,rail,numbers');

    assert.equal(api.formatMapLayersParam({
        ...api.DEFAULT_MAP_LAYERS,
        residents: true,
        jobs: true,
        rail: false,
    }), 'residents,jobs,numbers');
});

test('formatMapLayersParam returns "none" when every layer is turned off', () => {
    assert.equal(api.formatMapLayersParam({
        residents: false, jobs: false, developability: false, public: false, tram: false, rail: false, relief: false, distances: false, numbers: false,
    }), 'none');
});

test('parseMapLayersParam returns null when absent and supports explicit states and aliases', () => {
    assert.equal(api.parseMapLayersParam(null), null);
    assert.equal(api.parseMapLayersParam(undefined), null);

    assert.deepEqual(plain(api.parseMapLayersParam('none')), {
        residents: false, jobs: false, developability: false, public: false, tram: false, rail: false, relief: false, distances: false, numbers: false,
    });
    assert.deepEqual(plain(api.parseMapLayersParam('jobs,relief')), {
        residents: false, jobs: true, developability: false, public: false, tram: false, rail: false, relief: true, distances: false, numbers: false,
    });
    assert.deepEqual(plain(api.parseMapLayersParam('population,parcels,public-land,terrain,labels,unknown-token')), {
        residents: true, jobs: false, developability: true, public: true, tram: false, rail: false, relief: true, distances: false, numbers: true,
    });
});

test('round-trips every non-default layer state cleanly through URL params', () => {
    const state = {
        residents: true, jobs: true, developability: true, public: true, tram: true, rail: false, relief: true, distances: true, numbers: false,
    };
    const encoded = api.formatMapLayersParam(state);
    assert.equal(encoded, 'residents,jobs,developability,public,tram,relief,distances');
    assert.deepEqual(plain(api.parseMapLayersParam(encoded)), state);

    const url = api.applyMapLayersToUrl('https://planner.example/transit.html?project=42', state);
    assert.equal(new URL(url).searchParams.get('layers'), 'residents,jobs,developability,public,tram,relief,distances');
    const reset = api.applyMapLayersToUrl(url, api.DEFAULT_MAP_LAYERS);
    assert.equal(new URL(reset).searchParams.has('layers'), false);
});
