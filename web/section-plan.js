// A section of the network: the track a train covers between the chosen stations, in order. It answers which stretches
// of which tracks that is, where a track may be cut to build only a part of it, and what a stretch costs. Tracks and
// stations are plain records: { latlngs, levels, gauge, lengthM } and { trackIndex, dM } (dM is metres along the track).
// Pure UMD module; the page's side is section-picker.js.
(function initSectionPlan(root, factory) {
    const api = factory((root && root.LineServices) || (typeof require === 'function' ? require('./line-services.js') : null));
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__sectionPlan = api;
})(typeof self !== 'undefined' ? self : globalThis, function sectionPlanFactory(LINES) {
    'use strict';
    const CUT_STEP_M = 5;
    // A free end of a track up to this long is built with the last station; anything shorter than the least is never left over.
    const FREE_END_M = 300;
    const LEAST_PART_M = 50;
    const SAME_PLACE_M = 1;

    function mergeSpans(spans) {
        const merged = [];
        for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
            const last = merged[merged.length - 1];
            if (last && from <= last[1] + SAME_PLACE_M) last[1] = Math.max(last[1], to);
            else merged.push([from, to]);
        }
        return merged;
    }

    // The stretches through these stations, as Map(trackIndex → [[from, to], …]) in metres; null when no track joins two
    // of them. A single station covers no track.
    function route(tracks, stations, chosen) {
        const spans = new Map();
        for (let at = 1; at < chosen.length; at += 1) {
            const leg = LINES.legSections(tracks, stations, chosen[at - 1], chosen[at]);
            if (!leg) return null;
            for (const { trackIndex, from, to } of leg) {
                const metres = side => (side.station !== undefined ? stations[side.station].dM : side.end === 'start' ? 0 : tracks[trackIndex].lengthM);
                const ends = [metres(from), metres(to)].sort((a, b) => a - b);
                spans.set(trackIndex, [...(spans.get(trackIndex) || []), ends]);
            }
        }
        return new Map([...spans].map(([trackIndex, list]) => [trackIndex, mergeSpans(list)]));
    }

    // A stretch that can be built by itself: from a cut beside the platform at one end to a cut beside the platform at the
    // other. A short free end of the track past the last station belongs to it. `halfSpanM` is half a station's length
    // and `mayCut(dM)` says whether the track may be parted there; where it may not, the stretch runs to the track's end.
    function wholeStretch([from, to], { lengthM, stations, freeStart, freeEnd, mayCut }) {
        const outward = (edge, direction) => {
            const end = direction < 0 ? 0 : lengthM;
            if (Math.abs(end - edge) <= SAME_PLACE_M) return end;
            const beyond = stations.filter(station => (station.dM - edge) * direction > SAME_PLACE_M);
            if (!beyond.length && (direction < 0 ? freeStart : freeEnd) && Math.abs(end - edge) <= FREE_END_M) return end;
            const reach = station => (station ? station.halfSpanM : 0);
            const here = stations.find(station => Math.abs(station.dM - edge) <= SAME_PLACE_M);
            const next = beyond.sort((a, b) => Math.abs(a.dM - edge) - Math.abs(b.dM - edge))[0];
            const last = next ? next.dM - direction * (reach(next) + CUT_STEP_M) : end - direction * LEAST_PART_M;
            for (let dM = edge + direction * (reach(here) + CUT_STEP_M); (last - dM) * direction >= 0; dM += direction * CUT_STEP_M) {
                if (mayCut(dM)) return dM;
            }
            return end;
        };
        return [outward(from, -1), outward(to, 1)];
    }

    // At-grade track is a single object over several stretches (`segments`), which share its price by length.
    const inPieces = objects => objects.flatMap(({ dM0, dM1, segments, costEur, kind }) => {
        if (dM0 != null) return [{ dM0, dM1, costEur, kind }];
        const total = segments.reduce((sum, part) => sum + part.dM1 - part.dM0, 0);
        return segments.map(part => ({ dM0: part.dM0, dM1: part.dM1, kind, costEur: costEur * (part.dM1 - part.dM0) / total }));
    });

    // The metres of each kind of structure under a stretch: { 'at-grade': 1200, tunnel: 300 }.
    function lengthsBetween(objects, from, to, lengths = {}) {
        for (const { dM0, dM1, kind } of inPieces(objects)) {
            const lengthM = Math.min(to, dM1) - Math.max(from, dM0);
            if (lengthM > 0) lengths[kind] = (lengths[kind] || 0) + lengthM;
        }
        return lengths;
    }

    // What the structures under a stretch cost: each one's share by length. `objects` are { dM0, dM1, costEur }.
    function costBetween(objects, from, to) {
        return inPieces(objects).reduce((sum, { dM0, dM1, costEur }) => {
            const lengthM = dM1 - dM0;
            if (!(lengthM > 0)) return sum + (dM0 >= from && dM0 < to ? costEur : 0);
            return sum + costEur * Math.max(0, Math.min(to, dM1) - Math.max(from, dM0)) / lengthM;
        }, 0);
    }

    // The part of a line its trains can use while some of it is only planned. `stops` are the line's stations in order,
    // { offsetM, built }; `legs[i]` says whether the track from stop i to stop i+1 is built. The stretch with the most
    // built stations wins, as { stops: indices, fromM, toM }; no stops when fewer than two are joined.
    function runningPart(stops, legs) {
        let best = [], current = [];
        stops.forEach((stop, index) => {
            if (index && !legs[index - 1]) current = [];
            if (stop.built) current.push(index);
            if (current.length > best.length) best = [...current];
        });
        if (best.length < 2) return { stops: [], fromM: 0, toM: 0 };
        return { stops: best, fromM: stops[best[0]].offsetM, toM: stops[best[best.length - 1]].offsetM };
    }

    return Object.freeze({ route, wholeStretch, mergeSpans, lengthsBetween, costBetween, runningPart });
});
