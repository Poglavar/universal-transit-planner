// Where the "+" handles between route nodes go in edit mode. Pure: takes the
// route's nodes in screen pixels and returns the segments long enough on screen
// to carry a "+" without crowding the node handles at either end.
(function initRouteEditMidpoints(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__routeEditMidpoints = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createRouteEditMidpointsApi() {
    'use strict';

    // points: [{x, y}] in screen pixels, one per node. viewport: {width,
    // height} — a segment whose midpoint is off screen gets no handle.
    function midpointHandles(points, { minSegmentPx = 48, viewport = null, maxHandles = 200 } = {}) {
        const handles = [];
        if (!Array.isArray(points)) return handles;
        for (let i = 0; i < points.length - 1 && handles.length < maxHandles; i++) {
            const a = points[i];
            const b = points[i + 1];
            if (!a || !b) continue;
            const lengthPx = Math.hypot(b.x - a.x, b.y - a.y);
            if (!(lengthPx >= minSegmentPx)) continue;
            const x = (a.x + b.x) / 2;
            const y = (a.y + b.y) / 2;
            if (viewport && (x < 0 || y < 0 || x > viewport.width || y > viewport.height)) continue;
            handles.push({ segmentIndex: i, x, y });
        }
        return handles;
    }

    return Object.freeze({ midpointHandles });
}));
