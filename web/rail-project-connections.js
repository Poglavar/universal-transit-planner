// Pure geometry and cab-transition helpers for links between independently
// saved rail projects. Browser wiring lives in transit.js; tests run in Node.
(function initRailProjectConnections(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__railProjectConnections = api;
})(typeof window !== 'undefined' ? window : globalThis, function railProjectConnectionsFactory() {
    const DEG_TO_RAD = Math.PI / 180;
    const EARTH_RADIUS_M = 6371000;
    const DEFAULT_CENTRELINE_RADIUS_M = Object.freeze({
        monorail: 51.7,
        g1000: 26.4,
        g1435: 101.7,
    });
    const DEFAULT_MIN_STRAIGHT_ANGLE_DEG = 4;
    const DEFAULT_TANGENT_TAIL_M = 2.0;
    const DEFAULT_INCOMING_MARGIN_M = 0.5;
    const DEFAULT_WAY_CHAIN_TOLERANCE_M = 3.0;
    const DEFAULT_WAY_CHAIN_MIN_DOT = 0.65;

    function toLocalMeters(lat, lng, origin) {
        const cosLat = Math.cos(((lat + origin.lat) * 0.5) * DEG_TO_RAD);
        return {
            x: (lng - origin.lng) * DEG_TO_RAD * EARTH_RADIUS_M * cosLat,
            y: (lat - origin.lat) * DEG_TO_RAD * EARTH_RADIUS_M,
        };
    }

    function toLatLng(x, y, origin) {
        const lat = origin.lat + (y / EARTH_RADIUS_M) / DEG_TO_RAD;
        const cosLat = Math.max(1e-6, Math.cos(((lat + origin.lat) * 0.5) * DEG_TO_RAD));
        const lng = origin.lng + (x / (EARTH_RADIUS_M * cosLat)) / DEG_TO_RAD;
        return [lat, lng];
    }

    function nearestPointOnSegment(px, py, ax, ay, bx, by) {
        const dx = bx - ax;
        const dy = by - ay;
        const denom = dx * dx + dy * dy;
        const t = denom > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / denom)) : 0;
        const x = ax + dx * t;
        const y = ay + dy * t;
        return { t, x, y, distSq: (px - x) ** 2 + (py - y) ** 2 };
    }

    function nearestReferenceSnap(features, pointer, project, {
        gauge = null,
        maxDistancePx = 30,
    } = {}) {
        let best = null;
        for (const feature of features || []) {
            if (gauge && String(feature?.properties?.gauge || '') !== gauge) continue;
            const coordinates = feature?.geometry?.coordinates || [];
            const chainages = feature?.properties?.chainagesM || [];
            for (let index = 0; index < coordinates.length - 1; index += 1) {
                const a = project(coordinates[index]);
                const b = project(coordinates[index + 1]);
                const candidate = nearestPointOnSegment(pointer.x, pointer.y, a.x, a.y, b.x, b.y);
                if (best && candidate.distSq >= best.distSq) continue;
                const c0 = coordinates[index];
                const c1 = coordinates[index + 1];
                const startChainage = Number(chainages[index]);
                const endChainage = Number(chainages[index + 1]);
                const rawZ0 = c0.length > 2 ? Number(c0[2]) : NaN;
                const rawZ1 = c1.length > 2 ? Number(c1[2]) : NaN;
                const props = feature.properties || {};
                best = {
                    distSq: candidate.distSq,
                    t: candidate.t,
                    segmentIndex: index,
                    lat: Number(c0[1]) + (Number(c1[1]) - Number(c0[1])) * candidate.t,
                    lng: Number(c0[0]) + (Number(c1[0]) - Number(c0[0])) * candidate.t,
                    elevationM: Number.isFinite(rawZ0) && Number.isFinite(rawZ1)
                        ? rawZ0 + (rawZ1 - rawZ0) * candidate.t
                        : null,
                    trackChainageM: Number.isFinite(startChainage) && Number.isFinite(endChainage)
                        ? startChainage + (endChainage - startChainage) * candidate.t
                        : null,
                    projectId: props.projectId != null ? Number(props.projectId) : null,
                    projectName: props.projectName || null,
                    lineIndex: props.lineIndex != null ? Number(props.lineIndex) : null,
                    trackIndex: props.trackIndex != null ? Number(props.trackIndex) : null,
                    osmId: props.osmId != null ? String(props.osmId) : null,
                    referenceKind: props.referenceKind || 'rail',
                    gauge: props.gauge || null,
                    ref: props.ref || null,
                    name: props.name || null,
                    feature,
                };
            }
        }
        return best && best.distSq <= maxDistancePx ** 2 ? best : null;
    }

    function localVector(from, to) {
        const lat = (Number(from[0]) + Number(to[0])) * 0.5 * Math.PI / 180;
        return {
            x: (Number(to[1]) - Number(from[1])) * Math.cos(lat),
            y: Number(to[0]) - Number(from[0]),
        };
    }

    function normalized(vector) {
        const length = Math.hypot(vector.x, vector.y) || 1;
        return { x: vector.x / length, y: vector.y / length };
    }

    function chooseContinuingDirection(pointBeforeJunction, snap) {
        const coordinates = snap?.feature?.geometry?.coordinates || [];
        const index = Number(snap?.segmentIndex);
        if (!pointBeforeJunction || !coordinates[index] || !coordinates[index + 1]) return 1;
        const junction = [snap.lat, snap.lng];
        const incoming = normalized(localVector(pointBeforeJunction, junction));
        const forward = normalized(localVector(
            junction,
            [coordinates[index + 1][1], coordinates[index + 1][0]],
        ));
        const backward = normalized(localVector(
            junction,
            [coordinates[index][1], coordinates[index][0]],
        ));
        const forwardDot = incoming.x * forward.x + incoming.y * forward.y;
        const backwardDot = incoming.x * backward.x + incoming.y * backward.y;
        return forwardDot >= backwardDot ? 1 : -1;
    }

    function connectionChoices(junctions, {
        projectId,
        lineIndex,
        arrivalDirection,
        terminusOffsetM,
        toleranceM = 2,
    }) {
        const choices = [];
        for (const junction of junctions || []) {
            const ownPorts = (junction.ports || []).filter(port =>
                Number(port.projectId) === Number(projectId)
                && Number(port.lineIndex) === Number(lineIndex)
                && Number(port.outboundDirection) === -Number(arrivalDirection)
                && Math.abs(Number(port.lineOffsetM) - Number(terminusOffsetM)) <= toleranceM);
            if (ownPorts.length === 0) continue;
            for (const port of junction.ports || []) {
                if (Number(port.projectId) === Number(projectId)
                    && Number(port.lineIndex) === Number(lineIndex)) continue;
                choices.push({ junction, port });
            }
        }
        return choices;
    }

    function buildCabHandoffUrl(currentUrl, targetPort) {
        const url = new URL(currentUrl);
        url.searchParams.set('project', String(targetPort.projectId));
        url.searchParams.set('st3d', 'planner-cab');
        url.searchParams.set('line', String(Number(targetPort.lineIndex) + 1));
        url.searchParams.set('offset', Math.max(0, Number(targetPort.lineOffsetM) || 0).toFixed(1));
        url.searchParams.set('dir', Number(targetPort.outboundDirection) < 0 ? '-1' : '1');
        for (const name of ['loc', 'lat', 'lon', 'zoom']) url.searchParams.delete(name);
        return url.toString();
    }

    function hasPendingIntent(intents, sourceTrackId, sourceEndpoint) {
        return (intents || []).some(intent => (
            intent.sourceTrackId === sourceTrackId
            && intent.sourceEndpoint === sourceEndpoint
        ));
    }

    function removePendingIntent(intents, sourceTrackId, sourceEndpoint) {
        return (intents || []).filter(intent => !(
            intent.sourceTrackId === sourceTrackId
            && intent.sourceEndpoint === sourceEndpoint
        ));
    }

    function upsertPendingIntent(intents, nextIntent) {
        return [
            ...removePendingIntent(intents, nextIntent.sourceTrackId, nextIntent.sourceEndpoint),
            nextIntent,
        ];
    }

    function referenceSnapTargetName(snap) {
        if (!snap || typeof snap !== 'object') return null;
        for (const candidate of [snap.ref, snap.name, snap.projectName]) {
            if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
        }
        return null;
    }

    function formatReferenceSnapLabel(snap, t = null) {
        const target = referenceSnapTargetName(snap);
        if (snap?.referenceKind === 'tram') {
            if (typeof t === 'function') {
                return target
                    ? t('snapConnectToTramNamed', { target })
                    : t('snapConnectToTram');
            }
            return target ? `Connect to tram (${target})` : 'Connect to existing tram';
        }
        if (typeof t === 'function') {
            return target
                ? t('snapConnectToRailNamed', { target })
                : t('snapConnectToRail');
        }
        return target ? `Connect to ${target}` : 'Connect to existing railway';
    }

    function formatConnectionTurnoutWarning(turnout, t = null) {
        if (!turnout || turnout.ok) return null;
        const meters = Math.max(1, Math.ceil(Number(turnout.requiredLengthM || turnout.requiredTangentM || 0)));
        if (turnout.reason === 'short-target') {
            return typeof t === 'function'
                ? t('turnoutTargetTooShort', { meters })
                : `Target track too short for turnout curve (needs ${meters} m)`;
        }
        return typeof t === 'function'
            ? t('turnoutTooTight', { meters })
            : `Not enough room for turnout curve (needs ${meters} m)`;
    }

    function buildTargetWalk(snap, direction, allFeatures, origin, maxWalkM) {
        const startFeature = snap?.feature;
        const startCoords = startFeature?.geometry?.coordinates || [];
        const startIdx = Number(snap?.segmentIndex);
        if (!startCoords[startIdx] || !startCoords[startIdx + 1]) {
            return { samples: [], totalM: 0 };
        }
        const gauge = snap.gauge || startFeature?.properties?.gauge || null;
        const startChainage = Number.isFinite(snap.trackChainageM) ? snap.trackChainageM : null;
        const samples = [{
            distM: 0,
            x: 0,
            y: 0,
            lat: snap.lat,
            lng: snap.lng,
            feature: startFeature,
            segmentIndex: startIdx,
            t: Number(snap.t) || 0,
            chainageM: startChainage,
        }];
        let totalM = 0;
        let currentFeature = startFeature;
        let currentDir = direction >= 0 ? 1 : -1;
        const visited = new Set([startFeature]);

        const appendVertex = (feature, coord, segIndex, vertexT, chainageVal) => {
            const lat = Number(coord[1]);
            const lng = Number(coord[0]);
            const pt = toLocalMeters(lat, lng, origin);
            const prev = samples[samples.length - 1];
            const segLen = Math.hypot(pt.x - prev.x, pt.y - prev.y);
            if (segLen < 1e-4) return;
            totalM += segLen;
            samples.push({
                distM: totalM,
                x: pt.x,
                y: pt.y,
                lat,
                lng,
                feature,
                segmentIndex: segIndex,
                t: vertexT,
                chainageM: Number.isFinite(chainageVal) ? chainageVal : null,
            });
        };

        const walkFeatureFrom = (feature, dir, fromCoordIndex) => {
            const coords = feature?.geometry?.coordinates || [];
            const chainages = feature?.properties?.chainagesM || [];
            if (dir > 0) {
                for (let i = fromCoordIndex; i < coords.length; i += 1) {
                    const segIndex = Math.max(0, Math.min(coords.length - 2, i - 1));
                    appendVertex(feature, coords[i], segIndex, 1, Number(chainages[i]));
                    if (totalM >= maxWalkM) return;
                }
            } else {
                for (let i = fromCoordIndex; i >= 0; i -= 1) {
                    const segIndex = Math.max(0, Math.min(coords.length - 2, i));
                    appendVertex(feature, coords[i], segIndex, 0, Number(chainages[i]));
                    if (totalM >= maxWalkM) return;
                }
            }
        };

        walkFeatureFrom(currentFeature, currentDir, currentDir > 0 ? startIdx + 1 : startIdx);

        // OSM tramways are frequently split into short ways at crossings or stops.
        // Chain smoothly onto a continuing same-gauge way when reaching a way end.
        let hops = 0;
        while (totalM < maxWalkM && Array.isArray(allFeatures) && hops < 8) {
            hops += 1;
            const tail = samples[samples.length - 1];
            const prev = samples.length >= 2 ? samples[samples.length - 2] : null;
            const prevVec = prev
                ? normalized({ x: tail.x - prev.x, y: tail.y - prev.y })
                : null;
            let bestNext = null;
            for (const candidate of allFeatures) {
                if (!candidate || visited.has(candidate)) continue;
                if (gauge && candidate.properties?.gauge && candidate.properties.gauge !== gauge) continue;
                const coords = candidate.geometry?.coordinates || [];
                if (coords.length < 2) continue;
                const headPt = toLocalMeters(Number(coords[0][1]), Number(coords[0][0]), origin);
                const tailPt = toLocalMeters(Number(coords[coords.length - 1][1]), Number(coords[coords.length - 1][0]), origin);
                const candidates = [
                    { dir: 1, endpoint: headPt, nextCoord: coords[1], startIndex: 1 },
                    { dir: -1, endpoint: tailPt, nextCoord: coords[coords.length - 2], startIndex: coords.length - 2 },
                ];
                for (const option of candidates) {
                    const gapM = Math.hypot(option.endpoint.x - tail.x, option.endpoint.y - tail.y);
                    if (gapM > DEFAULT_WAY_CHAIN_TOLERANCE_M) continue;
                    const nextPt = toLocalMeters(Number(option.nextCoord[1]), Number(option.nextCoord[0]), origin);
                    const outVec = normalized({
                        x: nextPt.x - option.endpoint.x,
                        y: nextPt.y - option.endpoint.y,
                    });
                    const dot = prevVec ? (prevVec.x * outVec.x + prevVec.y * outVec.y) : 1;
                    if (dot < DEFAULT_WAY_CHAIN_MIN_DOT) continue;
                    if (!bestNext || dot > bestNext.dot) {
                        bestNext = { feature: candidate, dir: option.dir, startIndex: option.startIndex, dot };
                    }
                }
            }
            if (!bestNext) break;
            visited.add(bestNext.feature);
            currentFeature = bestNext.feature;
            currentDir = bestNext.dir;
            walkFeatureFrom(currentFeature, currentDir, bestNext.startIndex);
        }

        return { samples, totalM };
    }

    function sampleWalkAtDistance(walk, distM) {
        const { samples } = walk;
        if (!samples.length) return null;
        if (distM <= 0) return samples[0];
        for (let i = 1; i < samples.length; i += 1) {
            const a = samples[i - 1];
            const b = samples[i];
            if (distM <= b.distM + 1e-6) {
                const span = b.distM - a.distM;
                const frac = span > 1e-6 ? Math.max(0, Math.min(1, (distM - a.distM) / span)) : 0;
                const x = a.x + (b.x - a.x) * frac;
                const y = a.y + (b.y - a.y) * frac;
                const lat = a.lat + (b.lat - a.lat) * frac;
                const lng = a.lng + (b.lng - a.lng) * frac;
                const sameSeg = a.feature === b.feature && a.segmentIndex === b.segmentIndex;
                const chainageM = Number.isFinite(a.chainageM) && Number.isFinite(b.chainageM)
                    ? a.chainageM + (b.chainageM - a.chainageM) * frac
                    : null;
                return {
                    distM,
                    x,
                    y,
                    lat,
                    lng,
                    feature: b.feature,
                    segmentIndex: b.segmentIndex,
                    t: sameSeg ? a.t + (b.t - a.t) * frac : (b.t === 1 ? frac : 1 - frac),
                    chainageM,
                };
            }
        }
        return samples[samples.length - 1];
    }

    function sampleFilletArcLatLngs(inVec, outVec, radiusM, tangentM, origin, spacingM = 1.5) {
        const t1 = { x: -inVec.x * tangentM, y: -inVec.y * tangentM };
        const t2 = { x: outVec.x * tangentM, y: outVec.y * tangentM };
        const cross = inVec.x * outVec.y - inVec.y * outVec.x;
        const turnSign = cross >= 0 ? 1 : -1;
        const perpX = -inVec.y * turnSign;
        const perpY = inVec.x * turnSign;
        const center = { x: t1.x + perpX * radiusM, y: t1.y + perpY * radiusM };
        const startAngle = Math.atan2(t1.y - center.y, t1.x - center.x);
        const endAngle = Math.atan2(t2.y - center.y, t2.x - center.x);
        let sweep = endAngle - startAngle;
        if (turnSign > 0 && sweep < 0) sweep += Math.PI * 2;
        if (turnSign < 0 && sweep > 0) sweep -= Math.PI * 2;
        const arcLengthM = Math.abs(sweep) * radiusM;
        const steps = Math.max(4, Math.min(48, Math.ceil(arcLengthM / spacingM)));
        const points = [];
        for (let step = 0; step <= steps; step += 1) {
            const angle = startAngle + sweep * (step / steps);
            points.push(toLatLng(
                center.x + Math.cos(angle) * radiusM,
                center.y + Math.sin(angle) * radiusM,
                origin,
            ));
        }
        return points;
    }

    // Computes a circular tangent turnout curve from an approaching track segment
    // (`prevLatLng` -> `snap`) onto the snapped reference track. Returns a smooth
    // corner + tangent landing vertex (`cornerLatLng`, `tangentTargetLatLng`) that
    // TrackCurve renders as an exact circular arc, or `ok: false` with the shortfall
    // reason when either the incoming leg or target track lacks room for the radius.
    function computeConnectionTurnout(prevLatLng, snap, gauge, {
        minRadiusM = null,
        prevPointBeforePrev = null,
        allFeatures = null,
        minStraightAngleDeg = DEFAULT_MIN_STRAIGHT_ANGLE_DEG,
        tangentTailM = DEFAULT_TANGENT_TAIL_M,
        incomingMarginM = DEFAULT_INCOMING_MARGIN_M,
    } = {}) {
        if (!snap || !Number.isFinite(snap.lat) || !Number.isFinite(snap.lng)) return null;
        const cornerLatLng = [snap.lat, snap.lng];
        if (!Array.isArray(prevLatLng) || prevLatLng.length < 2) {
            return {
                ok: true,
                needsFillet: false,
                angleDeg: 0,
                requiredTangentM: 0,
                requiredLengthM: 0,
                availableIncomingM: Infinity,
                availableTargetM: Infinity,
                direction: 1,
                cornerLatLng,
                tangentTargetLatLng: null,
                targetSnapAtEnd: snap,
                previewArcLatLngs: [],
                reason: null,
            };
        }

        const radiusM = Number.isFinite(minRadiusM) && minRadiusM > 0
            ? minRadiusM
            : (DEFAULT_CENTRELINE_RADIUS_M[gauge] ?? DEFAULT_CENTRELINE_RADIUS_M.g1000);
        const origin = { lat: snap.lat, lng: snap.lng };
        const prevPt = toLocalMeters(Number(prevLatLng[0]), Number(prevLatLng[1]), origin);
        const incomingLen = Math.hypot(-prevPt.x, -prevPt.y);
        if (incomingLen < 1e-3) {
            return {
                ok: false,
                needsFillet: true,
                angleDeg: 0,
                requiredTangentM: 0,
                requiredLengthM: Math.ceil(radiusM),
                availableIncomingM: 0,
                availableTargetM: 0,
                direction: 1,
                cornerLatLng,
                tangentTargetLatLng: null,
                targetSnapAtEnd: snap,
                previewArcLatLngs: [prevLatLng, cornerLatLng],
                reason: 'short-incoming',
            };
        }
        const inVec = { x: -prevPt.x / incomingLen, y: -prevPt.y / incomingLen };

        // Account for any tangent pullback already consumed by the turn at prevLatLng.
        let prevTurnTangentM = 0;
        if (Array.isArray(prevPointBeforePrev) && prevPointBeforePrev.length >= 2) {
            const beforePt = toLocalMeters(
                Number(prevPointBeforePrev[0]),
                Number(prevPointBeforePrev[1]),
                origin,
            );
            const beforeLen = Math.hypot(prevPt.x - beforePt.x, prevPt.y - beforePt.y);
            if (beforeLen > 1e-3) {
                const beforeVec = {
                    x: (prevPt.x - beforePt.x) / beforeLen,
                    y: (prevPt.y - beforePt.y) / beforeLen,
                };
                const prevDot = Math.max(-1, Math.min(1, beforeVec.x * inVec.x + beforeVec.y * inVec.y));
                const prevAngleRad = Math.acos(prevDot);
                if (prevAngleRad * 180 / Math.PI >= 2) {
                    const bounded = Math.min(prevAngleRad, 179.5 * DEG_TO_RAD);
                    prevTurnTangentM = radiusM * Math.tan(bounded * 0.5);
                }
            }
        }

        const coords = snap.feature?.geometry?.coordinates || [];
        const segIdx = Number(snap.segmentIndex);
        if (!coords[segIdx] || !coords[segIdx + 1]) {
            return {
                ok: true,
                needsFillet: false,
                angleDeg: 0,
                requiredTangentM: 0,
                requiredLengthM: 0,
                availableIncomingM: incomingLen,
                availableTargetM: Infinity,
                direction: 1,
                cornerLatLng,
                tangentTargetLatLng: null,
                targetSnapAtEnd: snap,
                previewArcLatLngs: [],
                reason: null,
            };
        }

        const segA = toLocalMeters(Number(coords[segIdx][1]), Number(coords[segIdx][0]), origin);
        const segB = toLocalMeters(Number(coords[segIdx + 1][1]), Number(coords[segIdx + 1][0]), origin);
        const segFwd = normalized({ x: segB.x - segA.x, y: segB.y - segA.y });
        const dotFwd = inVec.x * segFwd.x + inVec.y * segFwd.y;
        const direction = dotFwd >= 0 ? 1 : -1;
        const tgtVec = direction > 0 ? segFwd : { x: -segFwd.x, y: -segFwd.y };

        const initialDot = Math.max(-1, Math.min(1, inVec.x * tgtVec.x + inVec.y * tgtVec.y));
        const initialAngleRad = Math.acos(initialDot);
        const initialAngleDeg = initialAngleRad * 180 / Math.PI;

        if (initialAngleDeg <= minStraightAngleDeg) {
            const neededIncomingM = prevTurnTangentM + incomingMarginM;
            const ok = incomingLen >= neededIncomingM;
            return {
                ok,
                needsFillet: false,
                angleDeg: initialAngleDeg,
                requiredTangentM: 0,
                requiredLengthM: ok ? 0 : Math.ceil(neededIncomingM),
                availableIncomingM: incomingLen,
                availableTargetM: Infinity,
                direction,
                cornerLatLng,
                tangentTargetLatLng: null,
                targetSnapAtEnd: snap,
                previewArcLatLngs: ok ? [] : [prevLatLng, cornerLatLng],
                reason: ok ? null : 'short-incoming',
            };
        }

        const initialTangentM = radiusM * Math.tan(initialAngleRad * 0.5);
        const maxWalkM = Math.max(initialTangentM * 2.5 + 25, radiusM * 2 + 25);
        const walk = buildTargetWalk(snap, direction, allFeatures, origin, maxWalkM);
        const availableTargetM = walk.totalM;

        let desiredDistM = initialTangentM + tangentTailM;
        let effectiveAngleRad = initialAngleRad;
        let effectiveTangentM = initialTangentM;
        let landedSample = null;
        let chordVec = tgtVec;
        let chordLen = 0;

        for (let iter = 0; iter < 3; iter += 1) {
            if (availableTargetM + 1e-6 < desiredDistM) break;
            const candidate = sampleWalkAtDistance(walk, desiredDistM);
            if (!candidate) break;
            const cLen = Math.hypot(candidate.x, candidate.y);
            if (cLen < 1e-3) break;
            const cVec = { x: candidate.x / cLen, y: candidate.y / cLen };
            const cDot = Math.max(-1, Math.min(1, inVec.x * cVec.x + inVec.y * cVec.y));
            const cAngleRad = Math.acos(cDot);
            const cTangentM = radiusM * Math.tan(Math.min(cAngleRad, 179.5 * DEG_TO_RAD) * 0.5);
            landedSample = candidate;
            chordVec = cVec;
            chordLen = cLen;
            effectiveAngleRad = cAngleRad;
            effectiveTangentM = cTangentM;
            if (cLen >= cTangentM + tangentTailM * 0.75) break;
            desiredDistM = Math.max(desiredDistM + 1.5, cTangentM + tangentTailM);
        }

        const effectiveAngleDeg = effectiveAngleRad * 180 / Math.PI;
        const neededIncomingM = prevTurnTangentM + effectiveTangentM + incomingMarginM;
        const neededTargetM = effectiveTangentM + tangentTailM;

        if (incomingLen < neededIncomingM) {
            return {
                ok: false,
                needsFillet: true,
                angleDeg: effectiveAngleDeg,
                requiredTangentM: effectiveTangentM,
                requiredLengthM: Math.ceil(neededIncomingM),
                availableIncomingM: incomingLen,
                availableTargetM,
                direction,
                cornerLatLng,
                tangentTargetLatLng: null,
                targetSnapAtEnd: snap,
                previewArcLatLngs: [prevLatLng, cornerLatLng],
                reason: 'short-incoming',
            };
        }

        if (!landedSample || availableTargetM + 1e-6 < neededTargetM || chordLen < effectiveTangentM + 0.5) {
            return {
                ok: false,
                needsFillet: true,
                angleDeg: effectiveAngleDeg,
                requiredTangentM: effectiveTangentM,
                requiredLengthM: Math.ceil(neededTargetM),
                availableIncomingM: incomingLen,
                availableTargetM,
                direction,
                cornerLatLng,
                tangentTargetLatLng: null,
                targetSnapAtEnd: snap,
                previewArcLatLngs: [prevLatLng, cornerLatLng],
                reason: 'short-target',
            };
        }

        const tangentTargetLatLng = [landedSample.lat, landedSample.lng];
        const previewArcLatLngs = [
            ...sampleFilletArcLatLngs(inVec, chordVec, radiusM, effectiveTangentM, origin),
            tangentTargetLatLng,
        ];
        const targetSnapAtEnd = landedSample.feature === snap.feature
            ? {
                ...snap,
                lat: landedSample.lat,
                lng: landedSample.lng,
                segmentIndex: landedSample.segmentIndex,
                t: landedSample.t,
                trackChainageM: landedSample.chainageM ?? snap.trackChainageM,
            }
            : {
                ...snap,
                lat: landedSample.lat,
                lng: landedSample.lng,
                feature: landedSample.feature,
                segmentIndex: landedSample.segmentIndex,
                t: landedSample.t,
                trackChainageM: landedSample.chainageM ?? snap.trackChainageM,
            };

        return {
            ok: true,
            needsFillet: true,
            angleDeg: effectiveAngleDeg,
            requiredTangentM: effectiveTangentM,
            requiredLengthM: Math.ceil(neededIncomingM),
            availableIncomingM: incomingLen,
            availableTargetM,
            direction,
            cornerLatLng,
            tangentTargetLatLng,
            targetSnapAtEnd,
            previewArcLatLngs,
            reason: null,
        };
    }

    return {
        buildCabHandoffUrl,
        chooseContinuingDirection,
        computeConnectionTurnout,
        connectionChoices,
        formatConnectionTurnoutWarning,
        formatReferenceSnapLabel,
        hasPendingIntent,
        nearestReferenceSnap,
        nearestPointOnSegment,
        referenceSnapTargetName,
        removePendingIntent,
        upsertPendingIntent,
    };
});
