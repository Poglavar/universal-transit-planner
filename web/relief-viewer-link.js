// The link from the planner to a 3D viewer of a proposal: the relief viewer
// (hr-reljef), or another one the city declares, such as a 3D city map.
//
// Which viewers exist is a fact about the city, so they are listed in its
// manifest (`proposalViewers`, see docs/city-manifest.md), in order of
// preference. A viewer may state the area it covers; the one used is the first
// whose area holds the whole proposal, so a line inside a city opens in the
// city's own 3D map and one that leaves it opens in the viewer that has
// ground everywhere.
//
// A viewer takes `?projekt=140`, or `?projekti=140,133` for several, and
// frames what it loads when the link carries no camera — which is exactly what
// is wanted here, so this deliberately passes NO lon/lat/h. Handing it the
// planner's map centre would open the viewer looking at wherever the user had
// scrolled to rather than at the proposal.
//
// It reads the SAVED project from the API, so a link is only meaningful for a
// project that has been saved and has no pending edits; the caller enforces
// that, and this returns an empty string when there is no id to point at.
//
// UMD so it stays a classic script in the page and can still be required by the
// node tests. Pure — no DOM, no fetch.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.ReliefViewerLink = api;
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
    // every point. A viewer that states no area covers everything. Null when
    // the city lists none, or none that fits.
    function pickViewer(viewers, points) {
        for (const viewer of Array.isArray(viewers) ? viewers : []) {
            if (!viewer) continue;
            if (!viewer.bounds || (points || []).every(point => holds(viewer.bounds, point))) return viewer;
        }
        return null;
    }

    // The address a viewer is embedded at: alone in a frame, driven by
    // messages, with whatever else the city asks it to open with.
    function viewerEmbedUrl(baseUrl, viewer) {
        if (!baseUrl) return '';
        const extra = viewer && viewer.embedQuery ? `&${viewer.embedQuery}` : '';
        return `${stripTrailingSlash(baseUrl)}/?embed=1${extra}`;
    }

    // Positive integers only, in order, without duplicates. A project id comes
    // from app state rather than from a user, but Number(null) is 0 and a "0"
    // in the query would send the viewer looking for a project that cannot
    // exist — silently, since it would simply find nothing to draw.
    function normalizeProjectIds(value) {
        const list = Array.isArray(value) ? value : [value];
        const seen = [];
        for (const entry of list) {
            const id = Number(entry);
            if (!Number.isInteger(id) || id <= 0) continue;
            if (seen.indexOf(id) === -1) seen.push(id);
        }
        return seen;
    }

    function reliefViewerUrl(baseUrl, projectIds) {
        const ids = normalizeProjectIds(projectIds);
        if (ids.length === 0 || !baseUrl) return '';
        const base = stripTrailingSlash(baseUrl);
        // The singular reads better for the usual case of one project, and the
        // viewer accepts either.
        const query = ids.length === 1
            ? `projekt=${ids[0]}`
            : `projekti=${ids.join(',')}`;
        return `${base}/?${query}`;
    }

    return {
        normalizeProjectIds,
        pickViewer,
        projectPoints,
        reliefViewerUrl,
        viewerBaseUrl,
        viewerEmbedUrl,
    };
}));
