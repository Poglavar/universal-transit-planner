// The curve a drawn track follows: straights between the drawn corners, and at each corner a
// circular arc of the gauge's smallest radius. One file so that every view of a proposal (the
// planner's map, a 3D viewer that copies this file) rounds a corner the same way.
//
// UMD so it stays a classic script in the page and can still be loaded by the node tests and
// as a module by another site. Pure — no DOM, no map library; positions are [lat, lng] pairs.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.TrackCurve = api;
}(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    'use strict';

    const DEG_TO_RAD = Math.PI / 180;
    const EARTH_RADIUS_M = 6371000;

    // Minimum curve radii are explicit planner constraints and can be tuned after manual
    // route-drawing review without changing the fillet/validation algorithm.
    const MIN_CURVE_RADIUS_M = Object.freeze({
        monorail: 50,
        g1000: 25,
        g1435: 100,
    });
    // Distance between the centres of a line's two tracks.
    const TRACK_CENTER_SPACING_M = Object.freeze({
        monorail: 3.4,
        g1000: 2.8,
        g1435: 3.4,
    });

    // User-drawn vertices are tangent intersections, not places where a rail may
    // kink. A valid route reserves R*tan(turn/2) metres on both sides of each
    // vertex, then replaces that corner with a circular arc at the gauge's minimum
    // radius. Adjacent arcs may share a straight segment but may never overlap.
    const MIN_TURN_DEG = 2;
    const MAX_TURN_DEG = 179.5;
    const SAMPLE_SPACING_M = 0.75;
    const LENGTH_EPSILON_M = 0.2;
    // Old saved routes are intentionally not migrated in this change. If one does
    // not yet have enough tangent length, retain a small local Bézier softening so
    // its train remains stable until the explicit one-off migration is approved.
    const LEGACY_MAX_FILLET_M = 8;
    const LEGACY_ADJ_LEN_FRACTION = 0.45;
    const LEGACY_MIN_ADJ_LEN_M = 2.4;

    function normalizeGauge(gauge) {
        return MIN_CURVE_RADIUS_M[gauge] ? gauge : 'g1000';
    }

    // The editable polyline is the midpoint between two tracks. Reserving the
    // vehicle minimum on the tighter inner track therefore requires adding
    // half the centre spacing to the centerline radius.
    function centrelineMinRadiusM(gauge) {
        const normalizedGauge = normalizeGauge(gauge);
        return MIN_CURVE_RADIUS_M[normalizedGauge] + TRACK_CENTER_SPACING_M[normalizedGauge] * 0.5;
    }

    function toLocalMeters(latlng, origin) {
        const cosLat = Math.cos(((latlng.lat + origin.lat) * 0.5) * DEG_TO_RAD);
        return {
            x: (latlng.lng - origin.lng) * DEG_TO_RAD * EARTH_RADIUS_M * cosLat,
            y: (latlng.lat - origin.lat) * DEG_TO_RAD * EARTH_RADIUS_M,
        };
    }

    function toLatLng(point, origin) {
        const lat = origin.lat + (point.y / EARTH_RADIUS_M) / DEG_TO_RAD;
        const cosLat = Math.max(1e-6, Math.cos(((lat + origin.lat) * 0.5) * DEG_TO_RAD));
        const lng = origin.lng + (point.x / (EARTH_RADIUS_M * cosLat)) / DEG_TO_RAD;
        return { lat, lng };
    }

    // Every quantity here is local: a turn reads three consecutive vertices, and a
    // segment's violation reads the two turns at its ends. `fromVertex`/`toVertex`
    // therefore let a caller that only cares about a few segments — a vertex drag,
    // a smoothing chunk rebuild — pay for those instead of walking a 3,000-node
    // line. Indices stay global in every returned array; entries outside the
    // window are simply absent, and `partial` says so.
    function buildCurvePlan(latlngs, minRadiusM, { fromVertex = null, toVertex = null } = {}) {
        if (!Array.isArray(latlngs) || latlngs.length < 2) {
            return { origin: null, points: [], segmentLengths: [], turns: [], violations: [] };
        }
        const lastIndex = latlngs.length - 1;
        const windowFrom = Number.isInteger(fromVertex) ? Math.max(0, Math.min(lastIndex, fromVertex)) : 0;
        const windowTo = Number.isInteger(toVertex) ? Math.max(windowFrom, Math.min(lastIndex, toVertex)) : lastIndex;
        const partial = windowFrom > 0 || windowTo < lastIndex;
        const origin = { lat: latlngs[0][0], lng: latlngs[0][1] };
        const pts = new Array(latlngs.length);
        for (let i = windowFrom; i <= windowTo; i++) {
            pts[i] = toLocalMeters({ lat: latlngs[i][0], lng: latlngs[i][1] }, origin);
        }
        const segmentLengths = new Array(lastIndex);
        for (let i = windowFrom; i < windowTo; i++) {
            segmentLengths[i] = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
        }

        const turns = new Array(pts.length).fill(null);
        const turnsFrom = Math.max(1, windowFrom + 1);
        const turnsTo = Math.min(lastIndex - 1, windowTo - 1);
        for (let i = turnsFrom; i <= turnsTo; i++) {
            const previous = pts[i - 1];
            const current = pts[i];
            const next = pts[i + 1];
            const incomingLength = segmentLengths[i - 1];
            const outgoingLength = segmentLengths[i];
            if (incomingLength < 1e-6 || outgoingLength < 1e-6) continue;
            const incomingX = (current.x - previous.x) / incomingLength;
            const incomingY = (current.y - previous.y) / incomingLength;
            const outgoingX = (next.x - current.x) / outgoingLength;
            const outgoingY = (next.y - current.y) / outgoingLength;
            const dot = Math.max(-1, Math.min(1, incomingX * outgoingX + incomingY * outgoingY));
            const angleRad = Math.acos(dot);
            const angleDeg = angleRad * 180 / Math.PI;
            if (angleDeg < MIN_TURN_DEG) continue;
            const boundedAngle = Math.min(angleRad, MAX_TURN_DEG * Math.PI / 180);
            turns[i] = {
                vertexIndex: i,
                angleRad,
                angleDeg,
                cross: incomingX * outgoingY - incomingY * outgoingX,
                incomingX,
                incomingY,
                outgoingX,
                outgoingY,
                incomingLength,
                outgoingLength,
                radiusM: minRadiusM,
                tangentM: minRadiusM * Math.tan(boundedAngle * 0.5),
            };
        }

        const violations = [];
        // A segment's verdict needs the turns at BOTH its ends. Inside a window the
        // outermost segment is missing one of them, so it is left unjudged rather
        // than judged against a turn that was never computed.
        const violationFrom = windowFrom === 0 ? 0 : windowFrom + 1;
        const violationTo = windowTo === lastIndex ? lastIndex - 1 : windowTo - 2;
        for (let segmentIndex = violationFrom; segmentIndex <= violationTo; segmentIndex++) {
            const startTurn = turns[segmentIndex];
            const endTurn = turns[segmentIndex + 1];
            const requiredM = (startTurn?.tangentM || 0) + (endTurn?.tangentM || 0);
            const actualM = segmentLengths[segmentIndex];
            if (requiredM <= actualM + LENGTH_EPSILON_M) continue;
            violations.push({
                segmentIndex,
                actualM,
                requiredM,
                shortfallM: requiredM - actualM,
                vertexIndices: [startTurn?.vertexIndex, endTurn?.vertexIndex]
                    .filter(index => Number.isInteger(index)),
            });
        }
        return { origin, points: pts, segmentLengths, turns, violations, minRadiusM, partial };
    }

    function pushUniquePoint(out, point, origin) {
        const ll = toLatLng(point, origin);
        const candidate = [ll.lat, ll.lng];
        const last = out[out.length - 1];
        if (!last || Math.abs(last[0] - candidate[0]) > 1e-10 || Math.abs(last[1] - candidate[1]) > 1e-10) {
            out.push(candidate);
        }
    }

    function appendCircularCurve(out, current, turn, origin, sampleSpacingM) {
        if (!turn || Math.abs(turn.cross) < 1e-7) return false;
        const tangentM = turn.tangentM;
        const entry = {
            x: current.x - turn.incomingX * tangentM,
            y: current.y - turn.incomingY * tangentM,
        };
        const exit = {
            x: current.x + turn.outgoingX * tangentM,
            y: current.y + turn.outgoingY * tangentM,
        };
        const direction = turn.cross > 0 ? 1 : -1;
        const center = {
            x: entry.x - turn.incomingY * direction * turn.radiusM,
            y: entry.y + turn.incomingX * direction * turn.radiusM,
        };
        const startAngle = Math.atan2(entry.y - center.y, entry.x - center.x);
        const endAngle = Math.atan2(exit.y - center.y, exit.x - center.x);
        let sweep = endAngle - startAngle;
        if (direction > 0 && sweep < 0) sweep += Math.PI * 2;
        if (direction < 0 && sweep > 0) sweep -= Math.PI * 2;
        const sampleCount = Math.max(
            4,
            Math.ceil((Math.abs(sweep) * turn.radiusM) / sampleSpacingM),
        );
        for (let sample = 0; sample <= sampleCount; sample++) {
            const angle = startAngle + sweep * (sample / sampleCount);
            pushUniquePoint(out, {
                x: center.x + Math.cos(angle) * turn.radiusM,
                y: center.y + Math.sin(angle) * turn.radiusM,
            }, origin);
        }
        return true;
    }

    function appendLegacyCurve(out, previous, current, next, origin, sampleSpacingM) {
        const incomingX = current.x - previous.x;
        const incomingY = current.y - previous.y;
        const outgoingX = next.x - current.x;
        const outgoingY = next.y - current.y;
        const incomingLength = Math.hypot(incomingX, incomingY);
        const outgoingLength = Math.hypot(outgoingX, outgoingY);
        if (incomingLength < LEGACY_MIN_ADJ_LEN_M || outgoingLength < LEGACY_MIN_ADJ_LEN_M) return false;
        const filletM = Math.min(
            LEGACY_MAX_FILLET_M,
            incomingLength * LEGACY_ADJ_LEN_FRACTION,
            outgoingLength * LEGACY_ADJ_LEN_FRACTION,
        );
        const entry = {
            x: current.x - (incomingX / incomingLength) * filletM,
            y: current.y - (incomingY / incomingLength) * filletM,
        };
        const exit = {
            x: current.x + (outgoingX / outgoingLength) * filletM,
            y: current.y + (outgoingY / outgoingLength) * filletM,
        };
        const sampleCount = Math.max(4, Math.ceil((filletM * 2) / sampleSpacingM));
        for (let sample = 0; sample <= sampleCount; sample++) {
            const t = sample / sampleCount;
            const omt = 1 - t;
            pushUniquePoint(out, {
                x: omt * omt * entry.x + 2 * omt * t * current.x + t * t * exit.x,
                y: omt * omt * entry.y + 2 * omt * t * current.y + t * t * exit.y,
            }, origin);
        }
        return true;
    }

    // The smoothed centreline is the concatenation of one independent chunk per
    // source vertex: the vertex itself, or the arc/fillet that replaces its corner.
    // `previousPoint` is only there so the chunk can drop a first sample that
    // coincides with the tail of the chunk before it, exactly as the single-pass
    // loop did. `sampleSpacingM` is how far apart the points along an arc are.
    function smoothedVertexChunk(latlngs, plan, invalidTurnIndices, index, previousPoint, sampleSpacingM = SAMPLE_SPACING_M) {
        const lastIndex = latlngs.length - 1;
        if (index === 0 || index === lastIndex) return [latlngs[index]];
        const scratch = previousPoint ? [previousPoint] : [];
        const seedLength = scratch.length;
        const turn = plan.turns[index];
        const appended = turn && turn.angleDeg < MAX_TURN_DEG
            && ((!invalidTurnIndices.has(index)
                && appendCircularCurve(scratch, plan.points[index], turn, plan.origin, sampleSpacingM))
                || appendLegacyCurve(
                    scratch, plan.points[index - 1], plan.points[index], plan.points[index + 1], plan.origin, sampleSpacingM,
                ));
        if (!appended) scratch.push(latlngs[index]);
        return scratch.slice(seedLength);
    }

    // A whole line rounded: its points in order, and per drawn vertex the chunk of
    // them that stands for it (see smoothedVertexChunk). A line of fewer than three
    // points has no corner and comes back as it is.
    function smoothTrack(latlngs, minRadiusM, { sampleSpacingM = SAMPLE_SPACING_M } = {}) {
        if (!Array.isArray(latlngs) || latlngs.length < 3) {
            const points = Array.isArray(latlngs) ? latlngs.slice() : [];
            return { plan: null, chunks: points.map(point => [point]), points };
        }
        const plan = buildCurvePlan(latlngs, minRadiusM);
        const invalidTurnIndices = new Set(plan.violations.flatMap(violation => violation.vertexIndices));
        const chunks = new Array(latlngs.length);
        const points = [];
        for (let i = 0; i < latlngs.length; i++) {
            const chunk = smoothedVertexChunk(latlngs, plan, invalidTurnIndices, i, points[points.length - 1], sampleSpacingM);
            chunks[i] = chunk;
            for (const point of chunk) points.push(point);
        }
        return { plan, chunks, points };
    }

    return {
        LENGTH_EPSILON_M,
        MAX_TURN_DEG,
        MIN_CURVE_RADIUS_M,
        MIN_TURN_DEG,
        SAMPLE_SPACING_M,
        TRACK_CENTER_SPACING_M,
        buildCurvePlan,
        centrelineMinRadiusM,
        smoothTrack,
        smoothedVertexChunk,
    };
}));
