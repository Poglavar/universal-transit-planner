// The 3D viewers of a city, such as its own 3D map or the relief viewer (hr-reljef), as the
// planner's 3D view embeds them (view-3d.js).
//
// Which viewers a city uses is configuration: the catalog in
// config/proposal-viewers.json, the city's priority list or its country's
// defaults, resolved by the build into the city config's `proposalViewers`
// (docs/proposal-viewers.md). A viewer may state the area it covers; the one
// used is the first whose area holds the whole proposal, so a line inside a city
// opens in the city's own 3D map and one that leaves it in the next viewer that
// covers it, or in none.
//
// Each viewer speaks a contract, its `adapter`. A viewer whose contract this
// page does not know is passed over.
//
// UMD so it stays a classic script in the page and can still be required by the
// node tests. Pure — no DOM, no fetch.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.ViewerLink = api;
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    function stripTrailingSlash(value) {
        return String(value || '').replace(/\/+$/, '');
    }

    function isLocalFrontend(hostname) {
        return hostname === 'localhost' || hostname === '127.0.0.1';
    }

    // Where a viewer is, seen from this page. Mirrors runtime-config.js's
    // local-vs-deployed split, for the same reason: in development the apps are
    // separate origins on separate ports (the viewer's `localUrl`, its own dev
    // server), and deployed they are paths on one host. A viewer is a SIBLING
    // of the planner there, not something under its base path: the planner
    // lives at /prijevoz and the relief viewer at /reljef, so the viewer's
    // `path` is taken from the site root. Empty when there is no viewer, or
    // none for this kind of page.
    function viewerBaseUrl(viewer, location) {
        if (!viewer) return '';
        const hostname = location && location.hostname;
        if (isLocalFrontend(hostname)) return stripTrailingSlash(viewer.localUrl);
        if (!viewer.path) return '';
        const origin = (location && location.origin) || '';
        return `${stripTrailingSlash(origin)}${stripTrailingSlash(viewer.path)}`;
    }

    function isCoordinate(value) {
        return typeof value === 'number' && Number.isFinite(value);
    }

    // Every place a proposal occupies, as [lat, lon]: the corners of its
    // tracks and its stations. Takes the planner's working project and the
    // saved project_data alike, which share these two fields.
    function projectPoints(project) {
        const points = [];
        const add = (point) => {
            if (Array.isArray(point) && isCoordinate(point[0]) && isCoordinate(point[1])) points.push(point);
        };
        for (const track of (project && project.tracks) || []) {
            for (const point of (track && track.latlngs) || []) add(point);
        }
        for (const station of (project && project.stations) || []) add(station && station.latlng);
        return points;
    }

    function holds(bounds, point) {
        return point[0] >= bounds.south && point[0] <= bounds.north
            && point[1] >= bounds.west && point[1] <= bounds.east;
    }

    // The viewer for a proposal: the first in the city's list whose area holds
    // every point and whose contract has an adapter here. A viewer that states
    // no area covers everything. Null when the city lists none, or none fits.
    function pickViewer(viewers, points) {
        for (const viewer of Array.isArray(viewers) ? viewers : []) {
            if (!viewer || !ADAPTERS[viewer.adapter]) continue;
            if (!viewer.bounds || (points || []).every(point => holds(viewer.bounds, point))) return viewer;
        }
        return null;
    }

    // A viewer's name in the page's language, else in English.
    function viewerLabel(viewer, language) {
        const label = (viewer && viewer.label) || {};
        return label[language] || label.en || '';
    }

    // The address a viewer is embedded at: alone in a frame, driven by
    // messages, in the page's language, with whatever else the city asks it to
    // open with.
    function viewerEmbedUrl(baseUrl, viewer, language) {
        if (!baseUrl) return '';
        const extra = viewer && viewer.embedQuery ? `&${viewer.embedQuery}` : '';
        return `${stripTrailingSlash(baseUrl)}/?embed=1${language ? `&lang=${language}` : ''}${extra}`;
    }

    // What each viewer contract (docs/proposal-viewers.md) can do. Both take a proposal and a place
    // to look at; the second also takes the planner's camera, clock, vehicles and covered edges,
    // and says where it was moved to. Kept equal to PROPOSAL_VIEWER_ADAPTERS in
    // scripts/lib/proposal-viewers.mjs by a test.
    const ADAPTERS = {
        'planner-embed-v1': { takesState: false },
        'planner-embed-v2': { takesState: true },
    };
    const takesState = viewer => Boolean(viewer && ADAPTERS[viewer.adapter]?.takesState);

    // The address a viewer is embedded at, or ''.
    function viewerEmbedAddress(viewer, location, language) {
        return viewer && ADAPTERS[viewer.adapter] ? viewerEmbedUrl(viewerBaseUrl(viewer, location), viewer, language) : '';
    }

    return {
        ADAPTER_IDS: Object.keys(ADAPTERS),
        pickViewer,
        projectPoints,
        takesState,
        viewerBaseUrl,
        viewerEmbedAddress,
        viewerEmbedUrl,
        viewerLabel,
    };
}));
