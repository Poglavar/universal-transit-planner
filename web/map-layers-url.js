// Serializes and restores the map layer toggles (?layers=...) so shared URLs
// preserve which layers are on or off (including turning default-on layers off).
(function initMapLayersUrl(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__mapLayersUrl = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createMapLayersUrlApi() {
    'use strict';

    const MAP_LAYER_KEYS = Object.freeze([
        'residents',
        'jobs',
        'developability',
        'public',
        'tram',
        'rail',
        'relief',
        'distances',
        'numbers',
    ]);

    const DEFAULT_MAP_LAYERS = Object.freeze({
        residents: false,
        jobs: false,
        developability: false,
        public: false,
        tram: false,
        rail: true,
        relief: false,
        distances: false,
        numbers: true,
    });

    const LAYER_ALIASES = Object.freeze({
        population: 'residents',
        parcels: 'developability',
        publicland: 'public',
        'public-land': 'public',
        trams: 'tram',
        railway: 'rail',
        terrain: 'relief',
        spacing: 'distances',
        labels: 'numbers',
    });

    function normalizeDefaults(defaults = DEFAULT_MAP_LAYERS) {
        const result = {};
        for (const key of MAP_LAYER_KEYS) {
            result[key] = Boolean(defaults && key in defaults ? defaults[key] : DEFAULT_MAP_LAYERS[key]);
        }
        return result;
    }

    function parseMapLayersParam(value) {
        if (value === null || value === undefined) return null;
        const state = {};
        for (const key of MAP_LAYER_KEYS) state[key] = false;
        const trimmed = String(value).trim().toLowerCase();
        if (!trimmed || trimmed === 'none' || trimmed === 'off' || trimmed === '0') {
            return state;
        }
        for (const rawToken of trimmed.split(',')) {
            const token = rawToken.trim();
            if (!token) continue;
            const canonical = LAYER_ALIASES[token] || token;
            if (Object.prototype.hasOwnProperty.call(state, canonical)) {
                state[canonical] = true;
            }
        }
        return state;
    }

    function formatMapLayersParam(state = {}, defaults = DEFAULT_MAP_LAYERS) {
        const base = normalizeDefaults(defaults);
        let differs = false;
        const active = [];
        for (const key of MAP_LAYER_KEYS) {
            const on = Boolean(state[key]);
            if (on !== base[key]) differs = true;
            if (on) active.push(key);
        }
        if (!differs) return null;
        return active.length > 0 ? active.join(',') : 'none';
    }

    function applyMapLayersToUrl(urlString, state = {}, defaults = DEFAULT_MAP_LAYERS) {
        const url = new URL(urlString, 'https://example.invalid/');
        const formatted = formatMapLayersParam(state, defaults);
        if (formatted === null) url.searchParams.delete('layers');
        else url.searchParams.set('layers', formatted);
        return url.toString();
    }

    return Object.freeze({
        MAP_LAYER_KEYS,
        DEFAULT_MAP_LAYERS,
        parseMapLayersParam,
        formatMapLayersParam,
        applyMapLayersToUrl,
    });
}));
