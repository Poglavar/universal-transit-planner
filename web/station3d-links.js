// Planner-only Station3D URL parsing: which session a link opens, and where.
// The engine's own session options (?future=1, ?radio=1) are read by
// Station3D.linkSessionOptions, so this parser never names them. Authored
// campaigns belong to downstream story hosts and are deliberately absent from
// this repository. The global is the planner's own: __station3DLinks belongs
// to the engine, which sets it when it loads.
(function exposePlannerSessionLinks(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.__plannerSessionLinks = api;
}(globalThis, function createPlannerLinks() {
    'use strict';

    function finiteNumber(value) {
        if (value == null || String(value).trim() === '') return null;
        const number = Number(value);
        return Number.isFinite(number) ? number : null;
    }

    function parseSessionQuery(search = '') {
        const params = new URLSearchParams(search);
        const requestedMode = (params.get('st3d') || '').trim().toLowerCase();
        const supportedModes = new Set(['walk', 'tram', 'planner-cab', 'scenario']);
        return Object.freeze({
            mode: supportedModes.has(requestedMode) ? requestedMode : '',
            lat: finiteNumber(params.get('lat')),
            lon: finiteNumber(params.get('lon')),
            headingDeg: finiteNumber(params.get('heading')) ?? 0,
            pitchDeg: finiteNumber(params.get('pitch')) ?? 0,
            railProfileMode: ['osm', 'solved'].includes(params.get('railProfile'))
                ? params.get('railProfile') : null,
            proposalIds: (params.get('proposals') || '')
                .split(',').map(value => value.trim()).filter(Boolean),
        });
    }

    function legacyExplorerRedirect(currentUrl, options = {}) {
        const url = new URL(currentUrl);
        const mode = (url.searchParams.get('st3d') || '').trim().toLowerCase();
        if (!['gta', 'campaign'].includes(mode)) return null;
        const configured = options.baseUrl
            || globalThis.__TRANSIT_RUNTIME_CONFIG__?.externalExplorerBaseUrl
            || globalThis.__TRANSIT_APP_CONFIG__?.externalExplorerBaseUrl;
        if (!configured) return null;
        const destination = new URL(configured, url.origin);
        destination.search = url.search;
        destination.hash = url.hash;
        return destination.href;
    }

    return Object.freeze({ parseSessionQuery, legacyExplorerRedirect });
}));
