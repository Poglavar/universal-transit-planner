// Pure per-track baked-world replacement decisions and solved civil-run
// packaging shared between Prijevoz's project lifecycle (hydrate, split, save,
// inspector toggle) and Station3D's openWalk / openCab payloads.
//
// UMD: classic scripts get window.__trackReplacements, Node tests require() it.
// Pure — no DOM, no fetch, no Leaflet.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__trackReplacements = api;
}(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';

    const EARTH_RADIUS_M = 6371000;
    const DEG_TO_RAD = Math.PI / 180;
    const VALID_ACTIONS = new Set(['replace', 'keep']);
    const VALID_MODES = new Set(['rail', 'tram']);

    function finiteOrNull(value) {
        if (typeof value === 'number') return Number.isFinite(value) ? value : null;
        if (typeof value === 'string' && value.trim() !== '') {
            const parsed = Number(value);
            return Number.isFinite(parsed) ? parsed : null;
        }
        return null;
    }

    function modeFromGauge(gauge) {
        return String(gauge || '').trim().toLowerCase() === 'g1000' ? 'tram' : 'rail';
    }

    function normalizeLonLatPolyline(raw) {
        if (!Array.isArray(raw) || raw.length < 2) return null;
        const out = [];
        for (const pt of raw) {
            if (!Array.isArray(pt) || pt.length < 2) continue;
            const lon = finiteOrNull(pt[0]);
            const lat = finiteOrNull(pt[1]);
            if (lon === null || lat === null) continue;
            const prev = out[out.length - 1];
            if (prev && Math.abs(prev[0] - lon) < 1e-9 && Math.abs(prev[1] - lat) < 1e-9) continue;
            out.push([lon, lat]);
        }
        return out.length >= 2 ? out : null;
    }

    function latlngsToLonLatPolyline(latlngs) {
        if (!Array.isArray(latlngs) || latlngs.length < 2) return null;
        const out = [];
        for (const pt of latlngs) {
            if (!Array.isArray(pt) || pt.length < 2) continue;
            const lat = finiteOrNull(pt[0]);
            const lng = finiteOrNull(pt[1]);
            if (lat === null || lng === null) continue;
            const prev = out[out.length - 1];
            if (prev && Math.abs(prev[0] - lng) < 1e-9 && Math.abs(prev[1] - lat) < 1e-9) continue;
            out.push([lng, lat]);
        }
        return out.length >= 2 ? out : null;
    }

    function normalizeReplacementDecision(raw, { defaultMode = 'rail' } = {}) {
        if (!raw || typeof raw !== 'object') return null;
        const target = typeof raw.target === 'string' ? raw.target.trim().slice(0, 160) : '';
        if (!target) return null;
        const rawAction = typeof raw.action === 'string' ? raw.action.trim().toLowerCase() : 'replace';
        const action = VALID_ACTIONS.has(rawAction) ? rawAction : 'replace';
        const rawMode = typeof raw.mode === 'string' ? raw.mode.trim().toLowerCase() : '';
        const mode = VALID_MODES.has(rawMode)
            ? rawMode
            : (VALID_MODES.has(defaultMode) ? defaultMode : 'rail');
        const ref = typeof raw.ref === 'string' ? raw.ref.trim().slice(0, 64) : '';
        const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 160) : '';
        const lateralTolM = finiteOrNull(raw.lateralTolM);
        const polyline = normalizeLonLatPolyline(raw.polyline);
        const decision = { target, action, mode };
        if (ref) decision.ref = ref;
        if (name) decision.name = name;
        if (lateralTolM !== null && lateralTolM > 0.5) decision.lateralTolM = lateralTolM;
        if (polyline) decision.polyline = polyline;
        return decision;
    }

    function referenceSegmentKey(reference) {
        if (!reference || typeof reference !== 'object') return '';
        const key = typeof reference.segmentKey === 'string' ? reference.segmentKey.trim() : '';
        if (key) return key;
        const ref = typeof reference.ref === 'string' ? reference.ref.trim() : '';
        if (ref) return ref.toLowerCase();
        return '';
    }

    // Normalizes any saved replacementDecisions on a track and automatically
    // seeds a `replace` corridor decision when the track carries a reference
    // corridor identity (`reference.segmentKey` or `reference.ref`) with no
    // explicit decision yet. Preserves explicit user `keep` overrides.
    function seedReplacementDecisions({
        replacementDecisions = null,
        reference = null,
        gauge = 'g1435',
    } = {}) {
        const defaultMode = modeFromGauge(gauge);
        const byTarget = new Map();
        const out = [];
        for (const raw of Array.isArray(replacementDecisions) ? replacementDecisions : []) {
            const norm = normalizeReplacementDecision(raw, { defaultMode });
            if (!norm) continue;
            const prevIdx = byTarget.get(norm.target);
            if (prevIdx !== undefined) {
                out[prevIdx] = norm;
            } else {
                byTarget.set(norm.target, out.length);
                out.push(norm);
            }
        }
        const segKey = referenceSegmentKey(reference);
        if (segKey) {
            const target = `corridor:${segKey}`;
            if (!byTarget.has(target)) {
                const seeded = normalizeReplacementDecision({
                    target,
                    action: 'replace',
                    mode: defaultMode,
                    ref: typeof reference.ref === 'string' ? reference.ref : '',
                    name: typeof reference.name === 'string' ? reference.name : '',
                }, { defaultMode });
                if (seeded) {
                    byTarget.set(seeded.target, out.length);
                    out.push(seeded);
                }
            }
        }
        return out;
    }

    function distanceMetersLonLat(lonA, latA, lonB, latB) {
        const midLatRad = ((latA + latB) * 0.5) * DEG_TO_RAD;
        const dx = (lonB - lonA) * Math.cos(midLatRad) * DEG_TO_RAD * EARTH_RADIUS_M;
        const dy = (latB - latA) * DEG_TO_RAD * EARTH_RADIUS_M;
        return Math.hypot(dx, dy);
    }

    function polylineLengthMeters(coordsLonLat) {
        let total = 0;
        for (let i = 1; i < coordsLonLat.length; i++) {
            total += distanceMetersLonLat(
                coordsLonLat[i - 1][0], coordsLonLat[i - 1][1],
                coordsLonLat[i][0], coordsLonLat[i][1],
            );
        }
        return total;
    }

    // Splits a [lon, lat] polyline at the closest point to junctionLonLat.
    // Returns { a, b } where either side is null if shorter than 1 m.
    function splitLonLatPolylineAt(polyline, junctionLonLat) {
        if (!Array.isArray(polyline) || polyline.length < 2 || !Array.isArray(junctionLonLat)) {
            return { a: null, b: null };
        }
        const jLon = Number(junctionLonLat[0]);
        const jLat = Number(junctionLonLat[1]);
        if (!Number.isFinite(jLon) || !Number.isFinite(jLat)) return { a: null, b: null };
        const cosLat = Math.max(0.05, Math.cos(jLat * DEG_TO_RAD));

        let bestSeg = 0;
        let bestT = 0;
        let bestDistSq = Infinity;
        let bestPt = polyline[0];

        for (let i = 0; i < polyline.length - 1; i++) {
            const [ax, ay] = polyline[i];
            const [bx, by] = polyline[i + 1];
            const dx = (bx - ax) * cosLat;
            const dy = by - ay;
            const lenSq = dx * dx + dy * dy;
            const px = (jLon - ax) * cosLat;
            const py = jLat - ay;
            const t = lenSq > 1e-18 ? Math.max(0, Math.min(1, (px * dx + py * dy) / lenSq)) : 0;
            const qx = ax + (bx - ax) * t;
            const qy = ay + (by - ay) * t;
            const ex = (jLon - qx) * cosLat;
            const ey = jLat - qy;
            const distSq = ex * ex + ey * ey;
            if (distSq < bestDistSq) {
                bestDistSq = distSq;
                bestSeg = i;
                bestT = t;
                bestPt = [qx, qy];
            }
        }

        const rawA = polyline.slice(0, bestSeg + 1);
        const lastA = rawA[rawA.length - 1];
        if (!lastA || Math.abs(lastA[0] - bestPt[0]) > 1e-9 || Math.abs(lastA[1] - bestPt[1]) > 1e-9) {
            rawA.push(bestPt);
        }
        const rawB = [bestPt];
        for (let i = bestSeg + 1; i < polyline.length; i++) {
            const pt = polyline[i];
            const prev = rawB[rawB.length - 1];
            if (Math.abs(prev[0] - pt[0]) > 1e-9 || Math.abs(prev[1] - pt[1]) > 1e-9) {
                rawB.push(pt);
            }
        }
        const a = rawA.length >= 2 && polylineLengthMeters(rawA) >= 1 ? rawA : null;
        const b = rawB.length >= 2 && polylineLengthMeters(rawB) >= 1 ? rawB : null;
        return { a, b };
    }

    // Splits a track's replacementDecisions cleanly across two split halves.
    // Explicit decision polylines are sliced at the junction; track-bound
    // decisions (no explicit polyline) are inherited by both halves with unique
    // `#a` / `#b` target suffixes so each half compiles and toggles independently.
    function splitTrackReplacementDecisions(decisions, latlngsA, latlngsB) {
        const list = Array.isArray(decisions) ? decisions : [];
        if (list.length === 0) return { a: [], b: [] };
        const junctionLatLng = Array.isArray(latlngsA) && latlngsA.length > 0
            ? latlngsA[latlngsA.length - 1]
            : (Array.isArray(latlngsB) && latlngsB.length > 0 ? latlngsB[0] : null);
        const junctionLonLat = junctionLatLng ? [junctionLatLng[1], junctionLatLng[0]] : null;
        const outA = [];
        const outB = [];
        for (const raw of list) {
            const d = normalizeReplacementDecision(raw);
            if (!d) continue;
            if (d.polyline && junctionLonLat) {
                const sliced = splitLonLatPolylineAt(d.polyline, junctionLonLat);
                if (sliced.a && sliced.b) {
                    outA.push({ ...d, target: `${d.target}#a`, polyline: sliced.a });
                    outB.push({ ...d, target: `${d.target}#b`, polyline: sliced.b });
                } else if (sliced.a) {
                    outA.push({ ...d, polyline: sliced.a });
                } else if (sliced.b) {
                    outB.push({ ...d, polyline: sliced.b });
                }
            } else {
                const hasA = Array.isArray(latlngsA) && latlngsA.length >= 2;
                const hasB = Array.isArray(latlngsB) && latlngsB.length >= 2;
                if (hasA && hasB) {
                    outA.push({ ...d, target: `${d.target}#a` });
                    outB.push({ ...d, target: `${d.target}#b` });
                } else if (hasA) {
                    outA.push({ ...d });
                } else if (hasB) {
                    outB.push({ ...d });
                }
            }
        }
        return { a: outA, b: outB };
    }

    function setTrackReplacementAction(decisions, target, action) {
        const nextAction = VALID_ACTIONS.has(action) ? action : 'replace';
        return (Array.isArray(decisions) ? decisions : []).map((d) => (
            d && d.target === target ? { ...d, action: nextAction } : d
        ));
    }

    // Prepares Station3D-ready replacement decisions for one track, filling in
    // the track's WGS84 [lon, lat] polyline whenever a track-bound decision
    // omits an explicit polyline.
    function buildTrackReplacementDecisionsFor3D(track, fallbackCoordsLngLat) {
        const list = Array.isArray(track?.replacementDecisions) ? track.replacementDecisions : [];
        if (list.length === 0) return [];
        const defaultMode = modeFromGauge(track?.gauge);
        const fallback = normalizeLonLatPolyline(fallbackCoordsLngLat)
            || latlngsToLonLatPolyline(track?.latlngs);
        const out = [];
        for (const raw of list) {
            const d = normalizeReplacementDecision(raw, { defaultMode });
            if (!d) continue;
            const polyline = d.polyline || fallback;
            if (!polyline) continue;
            out.push({ ...d, polyline });
        }
        return out;
    }

    function publishedCivilStructure(regime) {
        const norm = String(regime || '').trim().toLowerCase();
        if (norm === 'tunnel') return 'tunnel';
        if (norm === 'viaduct' || norm === 'bridge') return 'viaduct';
        if (['formation', 'at-grade', 'cut', 'fill', 'embankment'].includes(norm)) {
            return 'formation';
        }
        return null;
    }

    // Converts a solved verticalProfile into Station3D's compact
    // `railCivilRuns: [{ startM, endM, structure }]`, using displayRegimes
    // (which apply the 8 m cover rule) when stamped, else raw regimes.
    function buildRailCivilRunsFromProfile(profile, lengthM) {
        if (!profile || typeof profile !== 'object') return [];
        const stepM = finiteOrNull(profile.stepM);
        const rawRegimes = Array.isArray(profile.displayRegimes) && profile.displayRegimes.length >= 2
            ? profile.displayRegimes
            : (Array.isArray(profile.regimes) && profile.regimes.length >= 2 ? profile.regimes : null);
        if (!rawRegimes || stepM === null || !(stepM > 0)) return [];
        const routeLengthM = finiteOrNull(lengthM) && Number(lengthM) > 0
            ? Number(lengthM)
            : (rawRegimes.length - 1) * stepM;
        const dAt = (index) => Math.min(index * stepM, routeLengthM);
        const runs = [];
        let startIndex = 0;
        let currentStructure = publishedCivilStructure(rawRegimes[0]) || 'formation';
        for (let i = 1; i <= rawRegimes.length; i++) {
            const nextStructure = i < rawRegimes.length
                ? (publishedCivilStructure(rawRegimes[i]) || 'formation')
                : null;
            if (nextStructure === currentStructure) continue;
            const startM = startIndex === 0 ? 0 : (dAt(startIndex - 1) + dAt(startIndex)) * 0.5;
            const endM = i >= rawRegimes.length ? routeLengthM : (dAt(i - 1) + dAt(i)) * 0.5;
            if (endM > startM + 1e-6) {
                const prev = runs[runs.length - 1];
                if (prev && prev.structure === currentStructure) {
                    prev.endM = Number(endM.toFixed(2));
                } else {
                    runs.push({
                        startM: Number(startM.toFixed(2)),
                        endM: Number(endM.toFixed(2)),
                        structure: currentStructure,
                    });
                }
            }
            startIndex = i;
            currentStructure = nextStructure;
        }
        return runs;
    }

    function reverseRailCivilRuns(runs, totalLengthM) {
        const total = finiteOrNull(totalLengthM);
        if (!Array.isArray(runs) || runs.length === 0 || total === null || !(total > 0)) return [];
        return runs
            .map((run) => ({
                startM: Number(Math.max(0, total - run.endM).toFixed(2)),
                endM: Number(Math.min(total, total - run.startM).toFixed(2)),
                structure: run.structure,
            }))
            .filter((run) => run.endM > run.startM + 1e-6)
            .reverse();
    }

    // Computes cumulative chainage (metres) aligned 1:1 with `coordinatesLngLat`.
    // When `targetLengthM` is supplied, rescales smoothly so smoothed curves
    // still match the original profile's `[0 .. targetLengthM]` portal chainages.
    function computeCumulativeChainagesM(coordinatesLngLat, targetLengthM = null) {
        if (!Array.isArray(coordinatesLngLat) || coordinatesLngLat.length < 2) return [];
        const raw = [0];
        let total = 0;
        for (let i = 1; i < coordinatesLngLat.length; i++) {
            const a = coordinatesLngLat[i - 1];
            const b = coordinatesLngLat[i];
            total += distanceMetersLonLat(Number(a[0]), Number(a[1]), Number(b[0]), Number(b[1]));
            raw.push(total);
        }
        const target = finiteOrNull(targetLengthM);
        const scale = target !== null && target > 0 && total > 0 ? target / total : 1;
        return raw.map((d) => Number((d * scale).toFixed(2)));
    }

    return {
        normalizeReplacementDecision,
        seedReplacementDecisions,
        splitTrackReplacementDecisions,
        setTrackReplacementAction,
        buildTrackReplacementDecisionsFor3D,
        buildRailCivilRunsFromProfile,
        reverseRailCivilRuns,
        computeCumulativeChainagesM,
    };
}));
