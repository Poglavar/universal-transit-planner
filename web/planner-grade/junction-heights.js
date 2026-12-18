// The height a track has to start or end at where it joins another track: a
// branch drawn off a line leaves at that line's rail height, so a junction on a
// viaduct or in a tunnel is not drawn down to the ground. The grade solver gets
// these as generated pins (never saved as user locks).
//
// UMD: classic scripts get window.__junctionHeights (never bare globals), node
// tests require()/import the same file. Pure — no DOM, no fetch.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.__junctionHeights = api;
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // A track end this close to another track's line is joined to it. Snapped
    // junctions share the vertex exactly; the slack absorbs lat/lng rounding.
    const JOIN_TOLERANCE_M = 1.5;
    const EARTH_RADIUS_M = 6371000;
    const RAD = Math.PI / 180;

    function finiteOrNull(value) {
        return typeof value === 'number' && Number.isFinite(value) ? value : null;
    }

    function haversineChainages(latlngs) {
        const out = [0];
        for (let i = 1; i < latlngs.length; i++) {
            const [lat1, lng1] = latlngs[i - 1];
            const [lat2, lng2] = latlngs[i];
            const s = Math.sin((lat2 - lat1) * RAD / 2) ** 2
                + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin((lng2 - lng1) * RAD / 2) ** 2;
            out.push(out[i - 1] + 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(s)));
        }
        return out;
    }

    // Where along `line` the point lies, if it lies within toleranceM of it.
    function chainageOnLine(point, latlngs, chainagesM, toleranceM) {
        const cosLat = Math.cos(point[0] * RAD);
        const toXY = ([lat, lng]) => [
            (lng - point[1]) * RAD * EARTH_RADIUS_M * cosLat,
            (lat - point[0]) * RAD * EARTH_RADIUS_M,
        ];
        let best = null;
        for (let i = 0; i < latlngs.length - 1; i++) {
            const [ax, ay] = toXY(latlngs[i]);
            const [bx, by] = toXY(latlngs[i + 1]);
            const vx = bx - ax, vy = by - ay;
            const lengthSq = vx * vx + vy * vy;
            const t = lengthSq > 0 ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / lengthSq)) : 0;
            const distanceM = Math.hypot(ax + vx * t, ay + vy * t);
            if (distanceM > toleranceM || (best && distanceM >= best.distanceM)) continue;
            best = { distanceM, dM: chainagesM[i] + (chainagesM[i + 1] - chainagesM[i]) * t };
        }
        return best ? best.dM : null;
    }

    // latlngs, chainagesM: the track being solved. neighbours: the other tracks
    // as [{latlngs, chainagesM?, elevAt(dM) → metres a.s.l. or null}].
    // Returns [{dM, elevAslM}] for each end that meets a neighbour whose height
    // there is known (the first such neighbour: at one junction they agree).
    function junctionPins(latlngs, chainagesM, neighbours, options) {
        const points = Array.isArray(latlngs) ? latlngs : [];
        if (points.length < 2) return [];
        const ownChainages = Array.isArray(chainagesM) && chainagesM.length === points.length
            ? chainagesM
            : haversineChainages(points);
        const toleranceM = finiteOrNull(options?.toleranceM) ?? JOIN_TOLERANCE_M;
        const ends = [
            { dM: ownChainages[0], point: points[0] },
            { dM: ownChainages[ownChainages.length - 1], point: points[points.length - 1] },
        ];
        const pins = [];
        for (const end of ends) {
            for (const neighbour of neighbours || []) {
                const line = neighbour?.latlngs;
                if (!Array.isArray(line) || line.length < 2 || typeof neighbour.elevAt !== 'function') continue;
                const lineChainages = Array.isArray(neighbour.chainagesM) && neighbour.chainagesM.length === line.length
                    ? neighbour.chainagesM
                    : haversineChainages(line);
                const dM = chainageOnLine(end.point, line, lineChainages, toleranceM);
                if (dM === null) continue;
                const elevAslM = finiteOrNull(neighbour.elevAt(dM));
                if (elevAslM === null) continue;
                pins.push({ dM: end.dM, elevAslM });
                break;
            }
        }
        return pins;
    }

    return { junctionPins, JOIN_TOLERANCE_M };
}));
