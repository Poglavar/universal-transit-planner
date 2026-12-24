// Where a drawn track meets the roads and railways that already exist, and what
// each meeting asks of the track's heights. Two kinds of evidence come out:
// the crossings themselves (for the elevation strip's dots), and the
// requirements the grade solver must honour:
//   - a road or railway bridge the track runs ALONG lifts the track over
//     everything that bridge crosses (the Jankomir overpass over Ljubljanska
//     avenija: a tram drawn along the street rides the overpass);
//   - a motorway, trunk road or main railway crossed in the open must be
//     passed over or under, never at grade. Ordinary streets, tram tracks,
//     sidings and yards may be crossed at grade, and so may anything that
//     already sits on its own bridge or in its own tunnel;
//   - a river or lake is passed over or under from bank to bank.
// A bridge or tunnel with nothing underneath to measure from (a bridge over
// water, a tunnel through a hill) becomes the solver's existing soft structure
// constraint instead: there is no clearance to invent.
//
// UMD: classic scripts get window.__clearanceRequirements (never bare
// globals), node tests require()/import the same file. Pure — no DOM, no fetch.
(function (root, factory) {
    const api = factory(
        typeof require === 'function' ? require('./road-crossing.js') : root.__roadCrossing,
        typeof require === 'function' ? require('./self-crossing.js') : root.__selfCrossing,
        typeof require === 'function' ? require('../tunnel-cover-rule.js') : root.__tunnelCoverRule,
    );
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.__clearanceRequirements = api;
}(typeof self !== 'undefined' ? self : this, function (roadCrossing, selfCrossing, tunnelCover) {
    'use strict';

    if (!roadCrossing) throw new Error('road-crossing.js must load before clearance-requirements.js');
    if (!selfCrossing) throw new Error('self-crossing.js must load before clearance-requirements.js');
    if (!tunnelCover) throw new Error('tunnel-cover-rule.js must load before clearance-requirements.js');

    // A motorway underpass must fit the whole tunnel. A railway also needs
    // the separation the solver already keeps where a track crosses itself
    // (self-crossing.js). The solver aims a metre past each minimum (6 m over a
    // road is the elevation editor's design target), so grid quantisation and
    // the interpolation between terrain samples cannot eat the minimum.
    const ROAD = roadCrossing.DEFAULT_THRESHOLDS;
    const RAIL_SEPARATION_M = selfCrossing.MIN_SEPARATION_M;
    const ROAD_UNDER_M = Math.min(ROAD.underMaxM, -tunnelCover.TUNNEL_FULL_COVER_MIN_M);
    const AIM_PAST_MINIMUM_M = 1;
    const CLEARANCE = Object.freeze({
        road: Object.freeze({
            overMinM: ROAD.overMinM,
            overTargetM: ROAD.overMinM + AIM_PAST_MINIMUM_M,
            underMaxM: ROAD_UNDER_M,
            underTargetM: ROAD_UNDER_M - AIM_PAST_MINIMUM_M,
        }),
        rail: Object.freeze({
            overMinM: RAIL_SEPARATION_M,
            overTargetM: RAIL_SEPARATION_M + AIM_PAST_MINIMUM_M,
            underMaxM: -RAIL_SEPARATION_M,
            underTargetM: -RAIL_SEPARATION_M - AIM_PAST_MINIMUM_M,
        }),
    });

    // Roads the line may not cross at grade, whatever runs on it.
    const MAJOR_HIGHWAYS = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link']);
    // Below this angle a meeting is the track running beside a feature, not
    // crossing it (road-crossing.js transverseIntersection's default).
    const MIN_CROSSING_ANGLE_DEG = 15;
    // "Runs along a structure": most of the structure lies within this offset
    // of the track and points the same way.
    const ALONG_MAX_OFFSET_M = 12;
    const ALONG_MAX_ANGLE_DEG = 25;
    const ALONG_MIN_SHARE = 0.6;
    const ALONG_SAMPLE_M = 4;
    const MIN_STRUCTURE_LENGTH_M = 15;
    // Crossings of one feature this close along the track are one crossing (a
    // way reported twice at a shared vertex); requirement points this close are
    // one physical crossing (the two rails of one railway, two carriageways).
    const SAME_CROSSING_M = 2;
    const SAME_REQUIREMENT_M = 12;
    // Water narrower than this runs through a culvert under the track. Wider water is measured this often from bank to
    // bank, so the whole crossing is a bridge.
    const WATER_MIN_M = 10;
    const WATER_SAMPLE_M = 20;
    // A crossing just past a bridge's end still lies under the bridge's deck.
    const UNDER_STRUCTURE_MARGIN_M = 3;

    const ALONG_EVIDENCE = 'osm-along';

    const EARTH_RADIUS_M = 6371000;
    const RAD = Math.PI / 180;

    // OSM tags arrive either flat (the /roads endpoint) or under properties.tags
    // (the city pack's reference rail files).
    function tag(feature, key) {
        const properties = feature?.properties || {};
        const value = properties[key] ?? properties.tags?.[key];
        return value == null || value === '' ? null : String(value);
    }

    function isBridge(feature) {
        const value = tag(feature, 'bridge');
        return value !== null && value !== 'no';
    }

    // A building passage is a road through a building at street level, and a
    // culvert carries water under the road: neither separates traffic.
    function isTunnel(feature) {
        const value = tag(feature, 'tunnel');
        return value !== null && value !== 'no' && value !== 'building_passage' && value !== 'culvert';
    }

    function layerOf(feature) {
        const value = Number(tag(feature, 'layer'));
        return Number.isFinite(value) ? value : 0;
    }

    // Already on its own structure, so a crossing with it is separated by what
    // exists today.
    function isSeparated(feature) {
        return isBridge(feature) || isTunnel(feature) || layerOf(feature) !== 0;
    }

    function featureKind(feature) {
        const properties = feature?.properties || {};
        if (properties.railway_type || properties.railway) return 'rail';
        if (properties.highway || properties.highway_type) return 'road';
        return null;
    }

    function featureRailway(feature) {
        const properties = feature?.properties || {};
        return properties.railway_type || properties.railway || null;
    }

    function featureHighway(feature) {
        const properties = feature?.properties || {};
        return properties.highway || properties.highway_type || null;
    }

    function featureOsmId(feature) {
        const properties = feature?.properties || {};
        const id = properties.osm_id ?? properties.osmId ?? properties.tags?.osm_id ?? null;
        return id == null ? null : String(id);
    }

    // Grade separation required: motorway and trunk roads, and railway lines
    // that are not sidings, yards, spurs or crossovers. Tram tracks are
    // crossed at grade as every street tram network does.
    function isMajor(feature) {
        const kind = featureKind(feature);
        if (kind === 'road') return MAJOR_HIGHWAYS.has(featureHighway(feature));
        if (kind === 'rail') return featureRailway(feature) === 'rail' && tag(feature, 'service') === null;
        return false;
    }

    function featureLines(feature) {
        const geometry = feature?.geometry;
        if (!geometry) return [];
        if (geometry.type === 'LineString') return [geometry.coordinates];
        if (geometry.type === 'MultiLineString') return geometry.coordinates;
        return [];
    }

    // Query boxes follow the route in metre-sized intervals, even when a
    // single straight leg crosses the city. Both boxes include the seam.
    function roadQueryPieces(points, chainages, lengthM) {
        if (points.length < 2 || !(lengthM > 0)) return [];
        const pieces = [];
        let piece = [points[0]];
        let boundary = lengthM;
        for (let i = 1; i < points.length; i++) {
            const start = chainages[i - 1], end = chainages[i];
            if (end <= start) continue;
            while (boundary <= end) {
                const t = (boundary - start) / (end - start);
                const seam = boundary === end ? points[i]
                    : points[i - 1].map((v, k) => v + (points[i][k] - v) * t);
                piece.push(seam);
                pieces.push(piece);
                piece = [seam];
                boundary += lengthM;
            }
            if (piece.at(-1) !== points[i]) piece.push(points[i]);
        }
        if (piece.length > 1) pieces.push(piece);
        return pieces;
    }

    function haversineChainages(latlngs) {
        const out = [0];
        for (let i = 1; i < latlngs.length; i++) {
            const [lat1, lng1] = latlngs[i - 1];
            const [lat2, lng2] = latlngs[i];
            const dLat = (lat2 - lat1) * RAD;
            const dLng = (lng2 - lng1) * RAD;
            const s = Math.sin(dLat / 2) ** 2
                + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLng / 2) ** 2;
            out.push(out[i - 1] + 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(s)));
        }
        return out;
    }

    // The track in local metres, with a coarse grid over its segments so a
    // feature segment only meets the track segments near it.
    const CELL_M = 100;
    function buildTrack(latlngs, chainagesM) {
        let latSum = 0;
        for (const point of latlngs) latSum += Number(point[0]);
        const lat0 = latSum / latlngs.length;
        const lng0 = Number(latlngs[0][1]);
        const cosLat = Math.cos(lat0 * RAD);
        const toX = (lng) => (Number(lng) - lng0) * RAD * EARTH_RADIUS_M * cosLat;
        const toY = (lat) => (Number(lat) - lat0) * RAD * EARTH_RADIUS_M;
        const xs = latlngs.map((point) => toX(point[1]));
        const ys = latlngs.map((point) => toY(point[0]));
        const cells = new Map();
        const key = (cx, cy) => `${cx},${cy}`;
        for (let i = 0; i < latlngs.length - 1; i++) {
            const cx0 = Math.floor(Math.min(xs[i], xs[i + 1]) / CELL_M);
            const cx1 = Math.floor(Math.max(xs[i], xs[i + 1]) / CELL_M);
            const cy0 = Math.floor(Math.min(ys[i], ys[i + 1]) / CELL_M);
            const cy1 = Math.floor(Math.max(ys[i], ys[i + 1]) / CELL_M);
            for (let cx = cx0; cx <= cx1; cx++) {
                for (let cy = cy0; cy <= cy1; cy++) {
                    const k = key(cx, cy);
                    if (!cells.has(k)) cells.set(k, []);
                    cells.get(k).push(i);
                }
            }
        }
        // Track segments whose cells overlap the box [x0,x1]×[y0,y1] grown by padM.
        const segmentsNear = (x0, y0, x1, y1, padM) => {
            const found = new Set();
            const cx0 = Math.floor((Math.min(x0, x1) - padM) / CELL_M);
            const cx1 = Math.floor((Math.max(x0, x1) + padM) / CELL_M);
            const cy0 = Math.floor((Math.min(y0, y1) - padM) / CELL_M);
            const cy1 = Math.floor((Math.max(y0, y1) + padM) / CELL_M);
            for (let cx = cx0; cx <= cx1; cx++) {
                for (let cy = cy0; cy <= cy1; cy++) {
                    for (const index of cells.get(key(cx, cy)) || []) found.add(index);
                }
            }
            return found;
        };
        return {
            xs, ys, chainagesM, toX, toY, segmentsNear,
            toLatLng: (x, y) => [y / (RAD * EARTH_RADIUS_M) + lat0, x / (RAD * EARTH_RADIUS_M * cosLat) + lng0],
        };
    }

    function segmentIntersection(ax, ay, bx, by, cx, cy, dx, dy) {
        const rx = bx - ax, ry = by - ay;
        const sx = dx - cx, sy = dy - cy;
        const denom = rx * sy - ry * sx;
        const rLength = Math.hypot(rx, ry), sLength = Math.hypot(sx, sy);
        if (!(rLength > 0) || !(sLength > 0)) return null;
        if (Math.abs(denom) <= 1e-9 * rLength * sLength) return null;
        const qx = cx - ax, qy = cy - ay;
        const t = (qx * sy - qy * sx) / denom;
        const u = (qx * ry - qy * rx) / denom;
        const eps = 1e-9;
        if (t < -eps || t > 1 + eps || u < -eps || u > 1 + eps) return null;
        return {
            t: Math.max(0, Math.min(1, t)),
            angleDeg: Math.asin(Math.min(1, Math.abs(denom) / (rLength * sLength))) * 180 / Math.PI,
        };
    }

    // Every point where the track crosses a feature: {dM, kind, highway,
    // railway, name, osmId, latlng, angleDeg, separated, major}. Rails keep only
    // genuine crossings (a route following a railway is not crossing it, the
    // rule the strip already applied); roads keep every meeting, as before.
    function findCrossings(track, features) {
        const crossings = [];
        for (const feature of features || []) {
            const kind = featureKind(feature);
            if (!kind) continue;
            const hits = [];
            for (const line of featureLines(feature)) {
                for (let k = 0; k < line.length - 1; k++) {
                    const cx = track.toX(line[k][0]), cy = track.toY(line[k][1]);
                    const dx = track.toX(line[k + 1][0]), dy = track.toY(line[k + 1][1]);
                    if (![cx, cy, dx, dy].every(Number.isFinite)) continue;
                    for (const i of track.segmentsNear(cx, cy, dx, dy, 0)) {
                        const hit = segmentIntersection(
                            track.xs[i], track.ys[i], track.xs[i + 1], track.ys[i + 1], cx, cy, dx, dy,
                        );
                        if (!hit) continue;
                        if (kind === 'rail' && hit.angleDeg < MIN_CROSSING_ANGLE_DEG) continue;
                        const dM = track.chainagesM[i] + (track.chainagesM[i + 1] - track.chainagesM[i]) * hit.t;
                        if (hits.some((existing) => Math.abs(existing.dM - dM) < SAME_CROSSING_M)) continue;
                        const x = track.xs[i] + (track.xs[i + 1] - track.xs[i]) * hit.t;
                        const y = track.ys[i] + (track.ys[i + 1] - track.ys[i]) * hit.t;
                        hits.push({ dM, angleDeg: hit.angleDeg, latlng: track.toLatLng(x, y) });
                    }
                }
            }
            for (const hit of hits) {
                crossings.push({
                    dM: hit.dM,
                    kind,
                    highway: kind === 'road' ? featureHighway(feature) : null,
                    railway: kind === 'rail' ? featureRailway(feature) : null,
                    name: feature?.properties?.name || tag(feature, 'name'),
                    osmId: featureOsmId(feature),
                    latlng: hit.latlng,
                    angleDeg: hit.angleDeg,
                    separated: isSeparated(feature),
                    major: isMajor(feature),
                });
            }
        }
        return crossings.sort((a, b) => a.dM - b.dM);
    }

    // Nearest point of the track to (x, y) within maxM: {distanceM, dM, dirX, dirY}.
    function nearestOnTrack(track, x, y, maxM) {
        let best = null;
        for (const i of track.segmentsNear(x, y, x, y, maxM)) {
            const ax = track.xs[i], ay = track.ys[i];
            const vx = track.xs[i + 1] - ax, vy = track.ys[i + 1] - ay;
            const lengthSq = vx * vx + vy * vy;
            if (!(lengthSq > 0)) continue;
            const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / lengthSq));
            const distanceM = Math.hypot(ax + vx * t - x, ay + vy * t - y);
            if (distanceM > maxM || (best && distanceM >= best.distanceM)) continue;
            const length = Math.sqrt(lengthSq);
            best = {
                distanceM,
                dM: track.chainagesM[i] + (track.chainagesM[i + 1] - track.chainagesM[i]) * t,
                dirX: vx / length,
                dirY: vy / length,
            };
        }
        return best;
    }

    // The stretch of track that runs along one structure, or null. Sampled
    // every few metres along the structure: a sample counts when the track is
    // within ALONG_MAX_OFFSET_M and points the same way (either direction).
    function alongStretch(track, feature) {
        let totalM = 0;
        let matchedM = 0;
        let dM0 = Infinity, dM1 = -Infinity;
        for (const line of featureLines(feature)) {
            for (let k = 0; k < line.length - 1; k++) {
                const ax = track.toX(line[k][0]), ay = track.toY(line[k][1]);
                const bx = track.toX(line[k + 1][0]), by = track.toY(line[k + 1][1]);
                const length = Math.hypot(bx - ax, by - ay);
                if (!(length > 0)) continue;
                const ux = (bx - ax) / length, uy = (by - ay) / length;
                const samples = Math.max(1, Math.ceil(length / ALONG_SAMPLE_M));
                for (let s = 0; s < samples; s++) {
                    const t = (s + 0.5) / samples;
                    const near = nearestOnTrack(track, ax + (bx - ax) * t, ay + (by - ay) * t, ALONG_MAX_OFFSET_M);
                    totalM += length / samples;
                    if (!near) continue;
                    const cosine = Math.min(1, Math.abs(near.dirX * ux + near.dirY * uy));
                    if (Math.acos(cosine) * 180 / Math.PI > ALONG_MAX_ANGLE_DEG) continue;
                    matchedM += length / samples;
                    dM0 = Math.min(dM0, near.dM);
                    dM1 = Math.max(dM1, near.dM);
                }
            }
        }
        if (totalM < MIN_STRUCTURE_LENGTH_M || matchedM < ALONG_MIN_SHARE * totalM) return null;
        return { dM0, dM1 };
    }

    // Bridges and tunnels the track runs along, overlapping ways of one
    // structure (a dual-carriageway bridge mapped as two ways) merged.
    function findAlongStructures(track, features) {
        const found = [];
        for (const feature of features || []) {
            const type = isBridge(feature) ? 'bridge' : (isTunnel(feature) ? 'tunnel' : null);
            if (!type || !featureKind(feature)) continue;
            const stretch = alongStretch(track, feature);
            if (!stretch) continue;
            found.push({
                type,
                dM0: stretch.dM0,
                dM1: stretch.dM1,
                osmIds: [featureOsmId(feature)].filter(Boolean),
                name: feature?.properties?.name || tag(feature, 'name'),
            });
        }
        found.sort((a, b) => a.dM0 - b.dM0);
        const merged = [];
        for (const structure of found) {
            const previous = merged[merged.length - 1];
            if (previous && previous.type === structure.type && structure.dM0 <= previous.dM1 + SAME_REQUIREMENT_M) {
                previous.dM1 = Math.max(previous.dM1, structure.dM1);
                previous.osmIds = [...new Set([...previous.osmIds, ...structure.osmIds])];
                previous.name ||= structure.name;
                continue;
            }
            merged.push({ ...structure });
        }
        return merged;
    }

    // The stretches of track over water, bank to bank: [[dM0, dM1], …]. `waters` are polygon features; an island is a
    // hole, or lies between two of them.
    function waterStretches(track, waters) {
        const spans = [];
        for (const { geometry } of waters || []) {
            const polygons = geometry?.type === 'Polygon' ? [geometry.coordinates]
                : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
            for (const rings of polygons) {
                const edges = rings.flatMap(ring => ring.slice(1).map((point, k) => [
                    track.toX(ring[k][0]), track.toY(ring[k][1]), track.toX(point[0]), track.toY(point[1])]));
                const banks = new Set([track.chainagesM[0], track.chainagesM[track.chainagesM.length - 1]]);
                for (const [cx, cy, dx, dy] of edges) {
                    for (const i of track.segmentsNear(cx, cy, dx, dy, 0)) {
                        const hit = segmentIntersection(track.xs[i], track.ys[i], track.xs[i + 1], track.ys[i + 1], cx, cy, dx, dy);
                        if (hit) banks.add(track.chainagesM[i] + (track.chainagesM[i + 1] - track.chainagesM[i]) * hit.t);
                    }
                }
                const inside = ([x, y]) => edges.reduce((odd, [cx, cy, dx, dy]) => (
                    (cy > y) !== (dy > y) && x < (dx - cx) * (y - cy) / (dy - cy) + cx ? !odd : odd), false);
                const cuts = [...banks].sort((a, b) => a - b);
                for (let k = 1; k < cuts.length; k++) {
                    if (inside(pointAt(track, (cuts[k - 1] + cuts[k]) / 2))) spans.push([cuts[k - 1], cuts[k]]);
                }
            }
        }
        spans.sort((a, b) => a[0] - b[0]);
        const merged = [];
        for (const [from, to] of spans) {
            const previous = merged[merged.length - 1];
            if (previous && from <= previous[1] + SAME_REQUIREMENT_M) previous[1] = Math.max(previous[1], to);
            else merged.push([from, to]);
        }
        return merged.filter(([from, to]) => to - from >= WATER_MIN_M);
    }

    function pointAt(track, dM) {
        const { chainagesM, xs, ys } = track;
        let i = 0;
        while (i < chainagesM.length - 2 && chainagesM[i + 1] < dM) i++;
        const lengthM = chainagesM[i + 1] - chainagesM[i];
        const t = lengthM > 0 ? (dM - chainagesM[i]) / lengthM : 0;
        return [xs[i] + (xs[i + 1] - xs[i]) * t, ys[i] + (ys[i + 1] - ys[i]) * t];
    }

    // Requirement points closer than SAME_REQUIREMENT_M are one physical
    // crossing; a group needs the stricter of its members' clearances.
    function groupCrossings(crossings) {
        const groups = [];
        for (const crossing of crossings) {
            const previous = groups[groups.length - 1];
            if (previous && crossing.dM - previous.dMs[previous.dMs.length - 1] <= SAME_REQUIREMENT_M) {
                previous.dMs.push(crossing.dM);
                previous.members.push(crossing);
                continue;
            }
            groups.push({ dMs: [crossing.dM], members: [crossing] });
        }
        return groups;
    }

    function strictest(members) {
        return members.some((member) => member.kind === 'rail') ? CLEARANCE.rail : CLEARANCE.road;
    }

    function displayName(crossing) {
        return crossing.name || crossing.highway || crossing.railway || null;
    }

    // latlngs: the track's vertices [[lat, lng], …]. options.chainagesM: the
    // caller's vertex chainages, so every dM lands in the profile's own domain.
    // options.roads / options.rails / options.waters: GeoJSON features.
    // Returns { crossings, requirements, structureConstraints }:
    //   requirement = { id, kind: 'along-bridge' | 'crossing' | 'water', dMs, mode:
    //     'over' | 'over-or-under', over: {minM, targetM}, under: {maxM,
    //     targetM} | null, label } — the grade solver's clearanceRequirements;
    //   structureConstraints = soft { type, dM0, dM1, osmWayIds, name,
    //     evidence: ALONG_EVIDENCE } for a structure with nothing underneath to
    //     measure from. The evidence value marks them as generated here, so a
    //     re-solve replaces them instead of stacking a second copy on the saved one.
    function findClearanceRequirements(latlngs, options) {
        const opts = options || {};
        const points = (Array.isArray(latlngs) ? latlngs : [])
            .filter((point) => Array.isArray(point) && Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1])));
        if (points.length < 2) return { crossings: [], requirements: [], structureConstraints: [] };
        const chainagesM = Array.isArray(opts.chainagesM) && opts.chainagesM.length === points.length
            ? opts.chainagesM
            : haversineChainages(points);
        const track = buildTrack(points, chainagesM);
        const features = [...(opts.roads || []), ...(opts.rails || [])];
        const crossings = findCrossings(track, features);
        const along = findAlongStructures(track, features);

        const requirements = [];
        const structureConstraints = [];
        const claimed = new Set();
        for (const structure of along) {
            const beneath = crossings.filter((crossing) => (
                crossing.dM >= structure.dM0 - UNDER_STRUCTURE_MARGIN_M
                && crossing.dM <= structure.dM1 + UNDER_STRUCTURE_MARGIN_M
                && crossing.angleDeg >= MIN_CROSSING_ANGLE_DEG
                && !crossing.separated
                && !structure.osmIds.includes(crossing.osmId)
            ));
            if (structure.type === 'bridge' && beneath.length > 0) {
                const clearance = strictest(beneath);
                const under = [...new Set(beneath.map(displayName).filter(Boolean))];
                requirements.push({
                    id: `along-bridge-${requirements.length + 1}`,
                    kind: 'along-bridge',
                    dMs: beneath.map((crossing) => crossing.dM),
                    mode: 'over',
                    over: { minM: clearance.overMinM, targetM: clearance.overTargetM },
                    under: null,
                    label: `most${structure.name ? ` ${structure.name}` : ''}`
                        + `${under.length ? ` preko: ${under.join(', ')}` : ''}`,
                    osmWayIds: structure.osmIds,
                });
                for (const crossing of beneath) claimed.add(crossing);
                continue;
            }
            structureConstraints.push({
                id: `along-${structure.type}-${structureConstraints.length + 1}`,
                type: structure.type,
                dM0: structure.dM0,
                dM1: structure.dM1,
                osmWayIds: structure.osmIds,
                name: structure.name || null,
                evidence: ALONG_EVIDENCE,
            });
        }

        const open = crossings.filter((crossing) => (
            crossing.major
            && !crossing.separated
            && crossing.angleDeg >= MIN_CROSSING_ANGLE_DEG
            && !claimed.has(crossing)
        ));
        for (const group of groupCrossings(open)) {
            const clearance = strictest(group.members);
            const names = [...new Set(group.members.map(displayName).filter(Boolean))];
            requirements.push({
                id: `crossing-${requirements.length + 1}`,
                kind: 'crossing',
                dMs: group.dMs,
                mode: 'over-or-under',
                over: { minM: clearance.overMinM, targetM: clearance.overTargetM },
                under: { maxM: clearance.underMaxM, targetM: clearance.underTargetM },
                label: `križanje${names.length ? ` s ${names.join(', ')}` : ''}`,
                osmWayIds: [...new Set(group.members.map((member) => member.osmId).filter(Boolean))],
            });
        }
        for (const [from, to] of waterStretches(track, opts.waters)) {
            const steps = Math.ceil((to - from) / WATER_SAMPLE_M);
            requirements.push({
                id: `water-${requirements.length + 1}`,
                kind: 'water',
                dMs: Array.from({ length: steps + 1 }, (_, step) => from + (to - from) * step / steps),
                mode: 'over-or-under',
                over: { minM: CLEARANCE.road.overMinM, targetM: CLEARANCE.road.overTargetM },
                under: { maxM: CLEARANCE.road.underMaxM, targetM: CLEARANCE.road.underTargetM },
                label: 'prijelaz preko vode',
                osmWayIds: [],
            });
        }
        requirements.sort((a, b) => a.dMs[0] - b.dMs[0]);
        return { crossings, requirements, structureConstraints };
    }

    return {
        findClearanceRequirements,
        roadQueryPieces,
        CLEARANCE,
        ALONG_EVIDENCE,
        MAJOR_HIGHWAYS,
        MIN_CROSSING_ANGLE_DEG,
        ALONG_MAX_OFFSET_M,
    };
}));
