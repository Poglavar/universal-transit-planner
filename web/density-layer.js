// Pure aggregation math and Leaflet Canvas renderer for the Residents & Jobs
// density display modes: heatmap, bubbles (with dual pie-split), hexes,
// diverging balance hexes, dot-density, administrative area choropleth,
// marching-squares density contours, and zoomed-in (z>=17) per-building counts.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__densityLayer = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const DENSITY_MODES = Object.freeze([
        'heatmap',
        'bubbles',
        'hexes',
        'balance',
        'dots',
        'areas',
        'contours',
    ]);
    const DEFAULT_DENSITY_MODE = 'heatmap';
    const BUILDING_LABELS_MIN_ZOOM = 17;
    const EARTH_RADIUS_M = 6378137;
    const SQRT3 = Math.sqrt(3);
    const MAX_MERCATOR_LAT = 85.05112878;

    const HEX_BREAKS_PER_KM2 = Object.freeze({
        residents: Object.freeze([600, 1800, 4000, 7500, 12000, 18000]),
        jobs: Object.freeze([400, 1200, 3000, 6500, 12000, 22000]),
        both: Object.freeze([1000, 3000, 7000, 13000, 22000, 35000]),
    });

    const CONTOUR_THRESHOLDS_PER_KM2 = Object.freeze({
        residents: Object.freeze([2000, 5000, 10000, 18000]),
        jobs: Object.freeze([1500, 5000, 12000, 24000]),
        both: Object.freeze([3000, 7500, 15000, 25000]),
    });

    const FALLBACK_PALETTES = Object.freeze({
        residents: Object.freeze({
            ramp: Object.freeze(['#dffaf5', '#a8ece2', '#64d8cd', '#22b8c2', '#0093b0', '#006f96', '#00496e']),
            bubbleFill: '#00a6be',
            bubbleStroke: '#005b7a',
            labelColor: '#00627d',
            dotColor: '#009bb5',
            contourColor: '#007d99',
            hexStroke: 'rgba(15, 23, 42, 0.14)',
        }),
        jobs: Object.freeze({
            ramp: Object.freeze(['#ffe2ec', '#ffb8d0', '#f784b2', '#ea4c97', '#d1247d', '#a61162', '#730743']),
            bubbleFill: '#e23191',
            bubbleStroke: '#8d0e54',
            labelColor: '#ad1265',
            dotColor: '#e0298b',
            contourColor: '#c41975',
            hexStroke: 'rgba(15, 23, 42, 0.14)',
        }),
        balanceStops: Object.freeze([
            [0, 149, 173],    // 0.00 pure residential (teal)
            [62, 194, 184],   // 0.25 mostly residential (seafoam)
            [234, 179, 8],    // 0.50 balanced mixed-use (warm gold)
            [236, 93, 150],   // 0.75 mostly jobs (coral-rose)
            [209, 22, 117],   // 1.00 pure jobs (magenta)
        ]),
        contourBoth: '#4f46e5',
    });

    function normalizeDensityMode(value) {
        const key = String(value || '').trim().toLowerCase();
        return DENSITY_MODES.includes(key) ? key : DEFAULT_DENSITY_MODE;
    }

    function clampLat(lat) {
        return Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
    }

    function latLngToMercator(lat, lng) {
        const clamped = clampLat(lat);
        const rad = (clamped * Math.PI) / 180;
        return {
            x: ((lng * Math.PI) / 180) * EARTH_RADIUS_M,
            y: Math.log(Math.tan(Math.PI / 4 + rad / 2)) * EARTH_RADIUS_M,
        };
    }

    function mercatorToLatLng(x, y) {
        const lng = (x / EARTH_RADIUS_M) * (180 / Math.PI);
        const lat = (2 * Math.atan(Math.exp(y / EARTH_RADIUS_M)) - Math.PI / 2) * (180 / Math.PI);
        return { lat, lng };
    }

    function mercatorScaleAtLat(lat) {
        const rad = (clampLat(lat) * Math.PI) / 180;
        return 1 / Math.max(0.15, Math.cos(rad));
    }

    // Flat-to-flat ground width (meters) of each hex cell per Leaflet zoom.
    function hexWidthMetersForZoom(zoom) {
        if (zoom >= 15) return 100;
        if (zoom >= 13) return 200;
        if (zoom >= 11) return 400;
        return 800;
    }

    // Regular hexagon ground area (km²) given flat-to-flat width d in meters.
    function hexAreaKm2(widthMeters) {
        return ((SQRT3 / 2) * widthMeters * widthMeters) / 1e6;
    }

    function cubeRound(qf, rf) {
        const sf = -qf - rf;
        let q = Math.round(qf);
        let r = Math.round(rf);
        const s = Math.round(sf);
        const dq = Math.abs(q - qf);
        const dr = Math.abs(r - rf);
        const ds = Math.abs(s - sf);
        if (dq > dr && dq > ds) q = -r - s;
        else if (dr > ds) r = -q - s;
        return { q, r };
    }

    function densityClassIndex(densityPerKm2, field) {
        const breaks = HEX_BREAKS_PER_KM2[field] || HEX_BREAKS_PER_KM2.residents;
        for (let i = 0; i < breaks.length; i += 1) {
            if (densityPerKm2 < breaks[i]) return i;
        }
        return breaks.length;
    }

    function hexVerticesLatLng(cx, cy, sizeMerc) {
        const vertices = new Array(6);
        for (let k = 0; k < 6; k += 1) {
            const angle = ((60 * k + 30) * Math.PI) / 180;
            vertices[k] = mercatorToLatLng(
                cx + sizeMerc * Math.cos(angle),
                cy + sizeMerc * Math.sin(angle),
            );
        }
        return vertices;
    }

    function aggregateHexes(points, zoom, centerLat = 45.8) {
        const widthM = hexWidthMetersForZoom(zoom);
        const areaKm2 = hexAreaKm2(widthM);
        const mercScale = mercatorScaleAtLat(centerLat);
        const widthMerc = widthM * mercScale;
        const sizeMerc = widthMerc / SQRT3;
        const buckets = new Map();

        for (let i = 0; i < points.length; i += 1) {
            const p = points[i];
            if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || !(p.value > 0)) continue;
            const m = latLngToMercator(p.lat, p.lng);
            const qf = ((SQRT3 / 3) * m.x - (1 / 3) * m.y) / sizeMerc;
            const rf = ((2 / 3) * m.y) / sizeMerc;
            const { q, r } = cubeRound(qf, rf);
            const key = `${q},${r}`;
            let cell = buckets.get(key);
            if (!cell) {
                cell = { q, r, sum: 0, count: 0 };
                buckets.set(key, cell);
            }
            cell.sum += p.value;
            cell.count += 1;
        }

        const cells = [];
        for (const cell of buckets.values()) {
            const cx = sizeMerc * SQRT3 * (cell.q + cell.r / 2);
            const cy = sizeMerc * 1.5 * cell.r;
            const center = mercatorToLatLng(cx, cy);
            cells.push({
                q: cell.q,
                r: cell.r,
                lat: center.lat,
                lng: center.lng,
                sum: cell.sum,
                count: cell.count,
                densityPerKm2: cell.sum / areaKm2,
                vertices: hexVerticesLatLng(cx, cy, sizeMerc),
            });
        }
        return { widthM, areaKm2, sizeMerc, cells };
    }

    function aggregateBalanceHexes(residentsPoints, jobsPoints, zoom, centerLat = 45.8) {
        const widthM = hexWidthMetersForZoom(zoom);
        const areaKm2 = hexAreaKm2(widthM);
        const mercScale = mercatorScaleAtLat(centerLat);
        const sizeMerc = (widthM * mercScale) / SQRT3;
        const buckets = new Map();

        const ingest = (pts, isJobs) => {
            for (let i = 0; i < pts.length; i += 1) {
                const p = pts[i];
                if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || !(p.value > 0)) continue;
                const m = latLngToMercator(p.lat, p.lng);
                const qf = ((SQRT3 / 3) * m.x - (1 / 3) * m.y) / sizeMerc;
                const rf = ((2 / 3) * m.y) / sizeMerc;
                const { q, r } = cubeRound(qf, rf);
                const key = `${q},${r}`;
                let cell = buckets.get(key);
                if (!cell) {
                    cell = { q, r, resSum: 0, jobSum: 0, count: 0 };
                    buckets.set(key, cell);
                }
                if (isJobs) cell.jobSum += p.value;
                else cell.resSum += p.value;
                cell.count += 1;
            }
        };
        ingest(residentsPoints || [], false);
        ingest(jobsPoints || [], true);

        const cells = [];
        for (const cell of buckets.values()) {
            const total = cell.resSum + cell.jobSum;
            if (!(total > 0)) continue;
            const cx = sizeMerc * SQRT3 * (cell.q + cell.r / 2);
            const cy = sizeMerc * 1.5 * cell.r;
            const center = mercatorToLatLng(cx, cy);
            cells.push({
                q: cell.q,
                r: cell.r,
                lat: center.lat,
                lng: center.lng,
                resSum: cell.resSum,
                jobSum: cell.jobSum,
                total,
                jobShare: cell.jobSum / total,
                densityPerKm2: total / areaKm2,
                vertices: hexVerticesLatLng(cx, cy, sizeMerc),
            });
        }
        return { widthM, areaKm2, cells };
    }

    function parseHexRgb(hex, fallback) {
        const m = String(hex || '').trim().match(/^#([0-9a-f]{6})$/i);
        if (!m) return fallback;
        const n = parseInt(m[1], 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }

    function balanceColorForShare(jobShare, stops = FALLBACK_PALETTES.balanceStops) {
        const t = Math.max(0, Math.min(1, Number(jobShare) || 0));
        const scaled = t * (stops.length - 1);
        const idx = Math.min(stops.length - 2, Math.floor(scaled));
        const f = scaled - idx;
        const a = stops[idx];
        const b = stops[idx + 1];
        const r = Math.round(a[0] + (b[0] - a[0]) * f);
        const g = Math.round(a[1] + (b[1] - a[1]) * f);
        const bl = Math.round(a[2] + (b[2] - a[2]) * f);
        return `rgb(${r}, ${g}, ${bl})`;
    }

    function balanceAlphaForDensity(densityPerKm2) {
        if (!(densityPerKm2 > 0)) return 0;
        const norm = Math.log1p(densityPerKm2 / 600) / Math.log1p(28000 / 600);
        return Math.max(0.16, Math.min(0.84, 0.16 + Math.min(1, norm) * 0.68));
    }

    // Ground cluster size (meters) for proportional bubbles; 0 means one bubble per building.
    function bubbleClusterMetersForZoom(zoom) {
        if (zoom >= 15) return 0;
        if (zoom >= 14) return 130;
        if (zoom >= 13) return 260;
        if (zoom >= 12) return 520;
        return 1000;
    }

    function bubbleRadiusPx(value, zoom, field) {
        if (!(value > 0)) return 0;
        const isBoth = field === 'both';
        const isJobs = field === 'jobs';
        let ref;
        let baseR;
        let minR;
        let maxR;
        if (zoom >= 15) {
            ref = isBoth ? 240 : isJobs ? 180 : 120;
            baseR = 14;
            minR = 2.6;
            maxR = 28;
        } else if (zoom >= 14) {
            ref = isBoth ? 900 : isJobs ? 600 : 450;
            baseR = 16;
            minR = 3;
            maxR = 30;
        } else if (zoom >= 13) {
            ref = isBoth ? 2600 : isJobs ? 1800 : 1400;
            baseR = 18;
            minR = 3;
            maxR = 32;
        } else {
            ref = isBoth ? 7500 : isJobs ? 5000 : 4000;
            baseR = 20;
            minR = 3;
            maxR = 34;
        }
        const r = baseR * Math.sqrt(value / ref);
        return Math.max(minR, Math.min(maxR, r));
    }

    function aggregateBubbles(points, zoom, centerLat = 45.8, field = 'residents') {
        const clusterM = bubbleClusterMetersForZoom(zoom);
        const bubbles = [];

        if (clusterM === 0) {
            for (let i = 0; i < points.length; i += 1) {
                const p = points[i];
                if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || !(p.value > 0)) continue;
                bubbles.push({
                    lat: p.lat,
                    lng: p.lng,
                    sum: p.value,
                    count: 1,
                    radiusPx: bubbleRadiusPx(p.value, zoom, field),
                });
            }
        } else {
            const stepMerc = clusterM * mercatorScaleAtLat(centerLat);
            const buckets = new Map();
            for (let i = 0; i < points.length; i += 1) {
                const p = points[i];
                if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || !(p.value > 0)) continue;
                const m = latLngToMercator(p.lat, p.lng);
                const gx = Math.floor(m.x / stepMerc);
                const gy = Math.floor(m.y / stepMerc);
                const key = `${gx},${gy}`;
                let bucket = buckets.get(key);
                if (!bucket) {
                    bucket = { sum: 0, count: 0, latWeighted: 0, lngWeighted: 0 };
                    buckets.set(key, bucket);
                }
                bucket.sum += p.value;
                bucket.count += 1;
                bucket.latWeighted += p.lat * p.value;
                bucket.lngWeighted += p.lng * p.value;
            }
            for (const b of buckets.values()) {
                bubbles.push({
                    lat: b.latWeighted / b.sum,
                    lng: b.lngWeighted / b.sum,
                    sum: b.sum,
                    count: b.count,
                    radiusPx: bubbleRadiusPx(b.sum, zoom, field),
                });
            }
        }

        bubbles.sort((a, b) => b.sum - a.sum);
        return { clusterM, bubbles };
    }

    // Combined pie-split bubbles when both residents and jobs are active.
    function aggregateDualBubbles(residentsPoints, jobsPoints, zoom, centerLat = 45.8) {
        const clusterM = bubbleClusterMetersForZoom(zoom);
        const stepMerc = clusterM > 0 ? clusterM * mercatorScaleAtLat(centerLat) : 0;
        const buckets = new Map();

        const ingest = (pts, isJobs) => {
            for (let i = 0; i < pts.length; i += 1) {
                const p = pts[i];
                if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || !(p.value > 0)) continue;
                let key;
                if (clusterM === 0) {
                    key = `${Math.round(p.lat * 1e6)},${Math.round(p.lng * 1e6)}`;
                } else {
                    const m = latLngToMercator(p.lat, p.lng);
                    key = `${Math.floor(m.x / stepMerc)},${Math.floor(m.y / stepMerc)}`;
                }
                let b = buckets.get(key);
                if (!b) {
                    b = { resSum: 0, jobSum: 0, count: 0, latWeighted: 0, lngWeighted: 0 };
                    buckets.set(key, b);
                }
                if (isJobs) b.jobSum += p.value;
                else b.resSum += p.value;
                b.count += 1;
                b.latWeighted += p.lat * p.value;
                b.lngWeighted += p.lng * p.value;
            }
        };
        ingest(residentsPoints || [], false);
        ingest(jobsPoints || [], true);

        const bubbles = [];
        for (const b of buckets.values()) {
            const total = b.resSum + b.jobSum;
            if (!(total > 0)) continue;
            bubbles.push({
                lat: b.latWeighted / total,
                lng: b.lngWeighted / total,
                resSum: b.resSum,
                jobSum: b.jobSum,
                total,
                count: b.count,
                radiusPx: bubbleRadiusPx(total, zoom, 'both'),
            });
        }
        bubbles.sort((a, b) => b.total - a.total);
        return { clusterM, bubbles };
    }

    // Deterministic fast hash -> [0, 1) so dot-density points never shimmer on pan/zoom.
    function deterministicUnit(a, b, c) {
        let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        h = (h ^ (h >>> 16)) >>> 0;
        return h / 4294967296;
    }

    function dotUnitForZoom(zoom) {
        if (zoom >= 16) return 5;
        if (zoom >= 14) return 10;
        return 25;
    }

    function generateDensityDots(residentsPoints, jobsPoints, zoom, centerLat = 45.8) {
        const unit = dotUnitForZoom(zoom);
        const jitterM = zoom >= 16 ? 14 : zoom >= 14 ? 24 : 38;
        const degLat = jitterM / 111320;
        const cosLat = Math.max(0.15, Math.cos((clampLat(centerLat) * Math.PI) / 180));
        const degLng = degLat / cosLat;
        const dots = [];

        const emit = (pts, fieldCode) => {
            for (let i = 0; i < pts.length; i += 1) {
                const p = pts[i];
                if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || !(p.value > 0)) continue;
                const latKey = Math.round(p.lat * 1e5);
                const lngKey = Math.round(p.lng * 1e5);
                const exact = p.value / unit;
                const whole = Math.floor(exact);
                const frac = exact - whole;
                const extra = frac > 0 && deterministicUnit(latKey, lngKey, fieldCode * 997 + 13) < frac ? 1 : 0;
                const count = Math.min(120, whole + extra);
                for (let k = 0; k < count; k += 1) {
                    const seed = fieldCode * 10007 + k * 31;
                    const angle = deterministicUnit(latKey, lngKey, seed + 1) * Math.PI * 2;
                    const dist = Math.sqrt(deterministicUnit(latKey, lngKey, seed + 2));
                    const order = deterministicUnit(latKey + k, lngKey - k, seed + 3);
                    dots.push({
                        lat: p.lat + Math.sin(angle) * dist * degLat,
                        lng: p.lng + Math.cos(angle) * dist * degLng,
                        field: fieldCode === 1 ? 'jobs' : 'residents',
                        order,
                    });
                }
            }
        };
        emit(residentsPoints || [], 0);
        emit(jobsPoints || [], 1);

        // Interleave residents and jobs dots deterministically so mixed areas never hide one layer.
        dots.sort((a, b) => a.order - b.order);
        return { unit, dots };
    }

    // ─── Administrative area choropleth helpers ──────────────────────────────
    function pointInRing(lng, lat, ring) {
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
            const xi = ring[i][0];
            const yi = ring[i][1];
            const xj = ring[j][0];
            const yj = ring[j][1];
            const intersect = ((yi > lat) !== (yj > lat))
                && (lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi);
            if (intersect) inside = !inside;
        }
        return inside;
    }

    function ringAreaKm2(ring, cosLat) {
        if (!ring || ring.length < 3) return 0;
        let sum = 0;
        const mPerDegLat = 111.32;
        const mPerDegLng = 111.32 * cosLat;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
            sum += (ring[j][0] * mPerDegLng) * (ring[i][1] * mPerDegLat)
                - (ring[i][0] * mPerDegLng) * (ring[j][1] * mPerDegLat);
        }
        return Math.abs(sum) * 0.5;
    }

    function prepareAreaFeatures(geojson) {
        const features = Array.isArray(geojson?.features) ? geojson.features : [];
        const prepared = [];
        for (let idx = 0; idx < features.length; idx += 1) {
            const f = features[idx];
            const geom = f?.geometry;
            if (!geom) continue;
            const polygons = geom.type === 'Polygon'
                ? [geom.coordinates]
                : geom.type === 'MultiPolygon'
                    ? geom.coordinates
                    : [];
            if (!polygons.length) continue;

            let minLng = Infinity;
            let minLat = Infinity;
            let maxLng = -Infinity;
            let maxLat = -Infinity;
            let bestRingArea = -1;
            let bestCenter = [0, 0];

            for (const poly of polygons) {
                const outer = poly[0] || [];
                let ringLngSum = 0;
                let ringLatSum = 0;
                for (let k = 0; k < outer.length; k += 1) {
                    const lng = outer[k][0];
                    const lat = outer[k][1];
                    if (lng < minLng) minLng = lng;
                    if (lng > maxLng) maxLng = lng;
                    if (lat < minLat) minLat = lat;
                    if (lat > maxLat) maxLat = lat;
                    ringLngSum += lng;
                    ringLatSum += lat;
                }
                if (outer.length > 0) {
                    const midLat = (minLat + maxLat) * 0.5;
                    const a = ringAreaKm2(outer, Math.max(0.15, Math.cos((midLat * Math.PI) / 180)));
                    if (a > bestRingArea) {
                        bestRingArea = a;
                        bestCenter = [ringLatSum / outer.length, ringLngSum / outer.length];
                    }
                }
            }

            const cosLat = Math.max(0.15, Math.cos((((minLat + maxLat) * 0.5) * Math.PI) / 180));
            let areaKm2 = 0;
            for (const poly of polygons) {
                if (!poly[0]) continue;
                let polyArea = ringAreaKm2(poly[0], cosLat);
                for (let h = 1; h < poly.length; h += 1) {
                    polyArea -= ringAreaKm2(poly[h], cosLat);
                }
                areaKm2 += Math.max(0, polyArea);
            }

            prepared.push({
                id: idx,
                name: String(f.properties?.name || f.properties?.division_name || `#${idx + 1}`),
                polygons,
                bbox: [minLng, minLat, maxLng, maxLat],
                areaKm2: Math.max(areaKm2, 0.005),
                labelLat: bestCenter[0],
                labelLng: bestCenter[1],
            });
        }
        return prepared;
    }

    function pointInPreparedArea(lng, lat, area) {
        const [minLng, minLat, maxLng, maxLat] = area.bbox;
        if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) return false;
        for (let p = 0; p < area.polygons.length; p += 1) {
            const poly = area.polygons[p];
            if (!poly[0] || !pointInRing(lng, lat, poly[0])) continue;
            let inHole = false;
            for (let h = 1; h < poly.length; h += 1) {
                if (pointInRing(lng, lat, poly[h])) {
                    inHole = true;
                    break;
                }
            }
            if (!inHole) return true;
        }
        return false;
    }

    // An area reaching past the loaded points has only part of its total, so it
    // is marked as not loaded and drawn without a figure.
    function aggregateAreas(preparedAreas, residentsPoints, jobsPoints, isAreaLoaded = () => true) {
        const areas = (preparedAreas || []).map(a => ({
            ...a,
            loaded: isAreaLoaded(a.bbox),
            resSum: 0,
            jobSum: 0,
            total: 0,
            resDensity: 0,
            jobDensity: 0,
            totalDensity: 0,
            jobShare: 0,
        }));
        if (!areas.length) return areas;

        const ingest = (pts, isJobs) => {
            for (let i = 0; i < pts.length; i += 1) {
                const p = pts[i];
                if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || !(p.value > 0)) continue;
                for (let a = 0; a < areas.length; a += 1) {
                    if (pointInPreparedArea(p.lng, p.lat, areas[a])) {
                        if (isJobs) areas[a].jobSum += p.value;
                        else areas[a].resSum += p.value;
                        break;
                    }
                }
            }
        };
        ingest(residentsPoints || [], false);
        ingest(jobsPoints || [], true);

        for (let a = 0; a < areas.length; a += 1) {
            const item = areas[a];
            item.total = item.resSum + item.jobSum;
            item.resDensity = item.resSum / item.areaKm2;
            item.jobDensity = item.jobSum / item.areaKm2;
            item.totalDensity = item.total / item.areaKm2;
            item.jobShare = item.total > 0 ? item.jobSum / item.total : 0;
        }
        return areas;
    }

    // ─── Smooth density contour rings (Gaussian grid + marching squares) ─────
    function makeGaussianKernel(sigmaCells) {
        const radius = Math.max(1, Math.min(8, Math.ceil(sigmaCells * 2.5)));
        const kernel = new Float32Array(radius * 2 + 1);
        let sum = 0;
        const denom = 2 * sigmaCells * sigmaCells;
        for (let i = -radius; i <= radius; i += 1) {
            const v = Math.exp(-(i * i) / denom);
            kernel[i + radius] = v;
            sum += v;
        }
        for (let i = 0; i < kernel.length; i += 1) kernel[i] /= sum;
        return { kernel, radius };
    }

    function gaussianBlur2D(grid, cols, rows, sigmaCells) {
        const { kernel, radius } = makeGaussianKernel(sigmaCells);
        const temp = new Float32Array(cols * rows);
        const out = new Float32Array(cols * rows);

        for (let y = 0; y < rows; y += 1) {
            const rowOff = y * cols;
            for (let x = 0; x < cols; x += 1) {
                let acc = 0;
                for (let k = -radius; k <= radius; k += 1) {
                    const sx = Math.max(0, Math.min(cols - 1, x + k));
                    acc += grid[rowOff + sx] * kernel[k + radius];
                }
                temp[rowOff + x] = acc;
            }
        }
        for (let y = 0; y < rows; y += 1) {
            for (let x = 0; x < cols; x += 1) {
                let acc = 0;
                for (let k = -radius; k <= radius; k += 1) {
                    const sy = Math.max(0, Math.min(rows - 1, y + k));
                    acc += temp[sy * cols + x] * kernel[k + radius];
                }
                out[y * cols + x] = acc;
            }
        }
        return out;
    }

    // Marching squares lookup: edges 0=top, 1=right, 2=bottom, 3=left.
    const MS_EDGES = Object.freeze([
        [],
        [[3, 2]],
        [[2, 1]],
        [[3, 1]],
        [[0, 1]],
        [[3, 0], [2, 1]],
        [[0, 2]],
        [[3, 0]],
        [[0, 3]],
        [[0, 2]],
        [[0, 1], [3, 2]],
        [[0, 1]],
        [[1, 3]],
        [[1, 2]],
        [[2, 3]],
        [],
    ]);

    function computeDensityContours(points, bounds, zoom, modeKey = 'both') {
        const west = bounds.west;
        const east = bounds.east;
        const south = bounds.south;
        const north = bounds.north;
        if (!(east > west && north > south)) {
            return { cols: 0, rows: 0, values: new Float32Array(0), levels: [], bounds };
        }
        const padLng = (east - west) * 0.30;
        const padLat = (north - south) * 0.30;
        const w = west - padLng;
        const e = east + padLng;
        const s = south - padLat;
        const n = north + padLat;
        const midLat = (s + n) * 0.5;
        const cosLat = Math.max(0.15, Math.cos((clampLat(midLat) * Math.PI) / 180));

        const cols = 88;
        const spanXKm = (e - w) * 111.32 * cosLat;
        const spanYKm = (n - s) * 111.32;
        const rows = Math.max(36, Math.min(96, Math.round((cols * spanYKm) / Math.max(0.1, spanXKm))));
        const cellWKm = spanXKm / cols;
        const cellHKm = spanYKm / rows;
        const cellAreaKm2 = Math.max(1e-6, cellWKm * cellHKm);

        const raw = new Float32Array(cols * rows);
        const invLng = cols / (e - w);
        const invLat = rows / (n - s);
        for (let i = 0; i < points.length; i += 1) {
            const p = points[i];
            if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || !(p.value > 0)) continue;
            const gx = Math.floor((p.lng - w) * invLng);
            const gy = Math.floor((n - p.lat) * invLat);
            if (gx < 0 || gx >= cols || gy < 0 || gy >= rows) continue;
            raw[gy * cols + gx] += p.value / cellAreaKm2;
        }

        const targetSigmaKm = zoom >= 15 ? 0.08 : zoom >= 13 ? 0.16 : 0.28;
        const sigmaCells = Math.max(1.2, Math.min(4.8, targetSigmaKm / Math.max(0.02, (cellWKm + cellHKm) * 0.5)));
        const values = gaussianBlur2D(raw, cols, rows, sigmaCells);

        const thresholds = CONTOUR_THRESHOLDS_PER_KM2[modeKey] || CONTOUR_THRESHOLDS_PER_KM2.both;
        const dLng = (e - w) / cols;
        const dLat = (n - s) / rows;
        const interp = (a, b, th) => {
            const d = b - a;
            if (Math.abs(d) < 1e-9) return 0.5;
            return Math.max(0, Math.min(1, (th - a) / d));
        };

        const levels = thresholds.map(threshold => {
            const segments = [];
            for (let y = 0; y < rows - 1; y += 1) {
                const row0 = y * cols;
                const row1 = (y + 1) * cols;
                for (let x = 0; x < cols - 1; x += 1) {
                    const tl = values[row0 + x];
                    const tr = values[row0 + x + 1];
                    const br = values[row1 + x + 1];
                    const bl = values[row1 + x];
                    const idx = (tl >= threshold ? 8 : 0)
                        | (tr >= threshold ? 4 : 0)
                        | (br >= threshold ? 2 : 0)
                        | (bl >= threshold ? 1 : 0);
                    const pairs = MS_EDGES[idx];
                    if (!pairs.length) continue;

                    const edgePoint = edge => {
                        let gx = x;
                        let gy = y;
                        if (edge === 0) { gx = x + interp(tl, tr, threshold); gy = y; }
                        else if (edge === 1) { gx = x + 1; gy = y + interp(tr, br, threshold); }
                        else if (edge === 2) { gx = x + interp(bl, br, threshold); gy = y + 1; }
                        else { gx = x; gy = y + interp(tl, bl, threshold); }
                        return [
                            n - (gy + 0.5) * dLat,
                            w + (gx + 0.5) * dLng,
                        ];
                    };

                    for (let k = 0; k < pairs.length; k += 1) {
                        segments.push([edgePoint(pairs[k][0]), edgePoint(pairs[k][1])]);
                    }
                }
            }
            return { threshold, segments };
        });

        return {
            cols,
            rows,
            values,
            thresholds,
            levels,
            paddedBounds: { west: w, east: e, south: s, north: n },
        };
    }

    // ─── Per-building counts for zoomed-in street view (z >= 17) ─────────────
    function aggregateBuildingLabels(residentsPoints, jobsPoints) {
        const byKey = new Map();
        const ingest = (pts, isJobs) => {
            for (let i = 0; i < pts.length; i += 1) {
                const p = pts[i];
                if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || !(p.value > 0)) continue;
                const key = `${Math.round(p.lat * 1e6)},${Math.round(p.lng * 1e6)}`;
                let entry = byKey.get(key);
                if (!entry) {
                    entry = { lat: p.lat, lng: p.lng, residents: 0, jobs: 0 };
                    byKey.set(key, entry);
                }
                if (isJobs) entry.jobs += p.value;
                else entry.residents += p.value;
            }
        };
        ingest(residentsPoints || [], false);
        ingest(jobsPoints || [], true);

        const items = [];
        for (const entry of byKey.values()) {
            const total = entry.residents + entry.jobs;
            if (total >= 1) items.push({ ...entry, total });
        }
        items.sort((a, b) => b.total - a.total);
        return items;
    }

    function formatCompactCount(value, locale = 'en') {
        if (!(value >= 1)) return '';
        if (value >= 1000) {
            const k = value / 1000;
            const formatted = k >= 10
                ? Math.round(k).toLocaleString(locale)
                : k.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
            return `${formatted}k`;
        }
        return Math.round(value).toLocaleString(locale);
    }

    function readCssPalettes() {
        if (typeof window === 'undefined' || !window.getComputedStyle || !document?.documentElement) {
            return FALLBACK_PALETTES;
        }
        const css = window.getComputedStyle(document.documentElement);
        const readVar = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
        const readField = field => {
            const fb = FALLBACK_PALETTES[field];
            const prefix = `--density-${field}`;
            return {
                ramp: fb.ramp.map((c, idx) => readVar(`${prefix}-${idx + 1}`, c)),
                bubbleFill: readVar(`${prefix}-bubble`, fb.bubbleFill),
                bubbleStroke: readVar(`${prefix}-stroke`, fb.bubbleStroke),
                labelColor: readVar(`${prefix}-label`, fb.labelColor),
                dotColor: readVar(`${prefix}-dot`, fb.dotColor),
                contourColor: readVar(`${prefix}-contour`, fb.contourColor),
                hexStroke: readVar('--density-hex-stroke', fb.hexStroke),
            };
        };
        const fbStops = FALLBACK_PALETTES.balanceStops;
        const balanceStops = [
            parseHexRgb(readVar('--density-balance-1', ''), fbStops[0]),
            parseHexRgb(readVar('--density-balance-2', ''), fbStops[1]),
            parseHexRgb(readVar('--density-balance-3', ''), fbStops[2]),
            parseHexRgb(readVar('--density-balance-4', ''), fbStops[3]),
            parseHexRgb(readVar('--density-balance-5', ''), fbStops[4]),
        ];
        return {
            residents: readField('residents'),
            jobs: readField('jobs'),
            balanceStops,
            contourBoth: readVar('--density-contour-both', FALLBACK_PALETTES.contourBoth),
        };
    }

    // Exact Leaflet L.Renderer._updateTransform formula (transform-origin: 0 0).
    // Keeps a padded Canvas layer locked pixel-for-pixel to base tiles on both
    // continuous wheel/pinch zoom ('zoom') and animated zoom ('zoomanim').
    function applyCanvasZoomTransform(L, map, canvas, paintedCenter, paintedZoom, padding, center, zoom) {
        if (!canvas || !map || !paintedCenter || paintedZoom == null) return;
        const scale = map.getZoomScale(zoom, paintedZoom);
        const viewHalf = map.getSize().multiplyBy(0.5 + padding);
        const currentCenterPoint = map.project(paintedCenter, zoom);
        const topLeftOffset = viewHalf.multiplyBy(-scale)
            .add(currentCenterPoint)
            .subtract(map._getNewPixelOrigin(center, zoom));
        if (L.Browser.any3d) {
            L.DomUtil.setTransform(canvas, topLeftOffset, scale);
        } else {
            L.DomUtil.setPosition(canvas, topLeftOffset);
        }
    }

    // Patch leaflet.heat's L.HeatLayer so it stays locked to base tiles during
    // continuous zoom ('zoom' frames) and zoom-out animations, matching L.Renderer.
    function patchHeatLayerZoomSync(L) {
        if (!L?.HeatLayer || L.HeatLayer.__densityZoomSyncPatched) return;
        L.HeatLayer.__densityZoomSyncPatched = true;
        const origOnAdd = L.HeatLayer.prototype.onAdd;
        const origOnRemove = L.HeatLayer.prototype.onRemove;
        const origReset = L.HeatLayer.prototype._reset;
        L.HeatLayer.include({
            onAdd(map) {
                origOnAdd.call(this, map);
                if (this._canvas) this._canvas.style.transformOrigin = '0 0';
                map.on('zoom', this._onContinuousZoom, this);
                map.on('viewreset resize', this._reset, this);
            },
            onRemove(map) {
                map.off('zoom', this._onContinuousZoom, this);
                map.off('viewreset resize', this._reset, this);
                origOnRemove.call(this, map);
            },
            _reset() {
                if (!this._map || !this._canvas) return;
                if (this._map._animatingZoom && this._paintedCenter) return;
                this._canvas.style.transformOrigin = '0 0';
                this._paintedCenter = this._map.getCenter();
                this._paintedZoom = this._map.getZoom();
                origReset.call(this);
            },
            _onContinuousZoom() {
                applyCanvasZoomTransform(
                    L, this._map, this._canvas,
                    this._paintedCenter, this._paintedZoom, 0,
                    this._map.getCenter(), this._map.getZoom(),
                );
            },
            _animateZoom(e) {
                applyCanvasZoomTransform(
                    L, this._map, this._canvas,
                    this._paintedCenter, this._paintedZoom, 0,
                    e.center, e.zoom,
                );
            },
        });
    }

    // ─── Unified Leaflet Canvas Composite Layer ──────────────────────────────
    function createDensityCompositeLayer(L, options) {
        const DensityCompositeLayer = L.Layer.extend({
            initialize(opts) {
                this._mode = normalizeDensityMode(opts.mode);
                this._residentsPoints = Array.isArray(opts.residentsPoints) ? opts.residentsPoints : [];
                this._jobsPoints = Array.isArray(opts.jobsPoints) ? opts.jobsPoints : [];
                this._residentsEnabled = Boolean(opts.residentsEnabled);
                this._jobsEnabled = Boolean(opts.jobsEnabled);
                this._preparedAreas = prepareAreaFeatures(opts.areasGeoJson);
                this._isAreaLoaded = opts.isAreaLoaded;
                this._locale = opts.locale || 'en';
                this._formatTooltip = opts.formatTooltip || null;
                this._padding = 0.25;
                this._pad = { x: 0, y: 0 };
                this._paintedCenter = null;
                this._paintedZoom = null;
                this._hoveredAreaId = null;
                this._dataVersion = 1;
                this._areasVersion = 1;
                this._cachedKey = null;
                this._cachedData = null;
                this._cachedLabelsVersion = 0;
                this._cachedLabels = [];
            },

            onAdd(map) {
                this._map = map;
                const canvas = L.DomUtil.create('canvas', 'leaflet-density-canvas leaflet-layer');
                canvas.style.transformOrigin = '0 0';
                if (map.options.zoomAnimation && L.Browser.any3d) {
                    L.DomUtil.addClass(canvas, 'leaflet-zoom-animated');
                }
                canvas.dataset.density = 'composite';
                canvas.dataset.densityMode = this._mode;
                this._canvas = canvas;
                map.getPanes().overlayPane.appendChild(canvas);

                const tooltip = L.DomUtil.create('div', 'density-area-tooltip');
                tooltip.hidden = true;
                map.getContainer().appendChild(tooltip);
                this._tooltip = tooltip;

                map.on('moveend viewreset resize', this._reset, this);
                map.on('zoom', this._onZoom, this);
                map.on('mousemove', this._onMouseMove, this);
                map.on('mouseout', this._onMouseOut, this);
                if (map.options.zoomAnimation && L.Browser.any3d) {
                    map.on('zoomanim', this._animateZoom, this);
                }
                this._reset();
            },

            onRemove(map) {
                map.off('moveend viewreset resize', this._reset, this);
                map.off('zoom', this._onZoom, this);
                map.off('mousemove', this._onMouseMove, this);
                map.off('mouseout', this._onMouseOut, this);
                map.off('zoomanim', this._animateZoom, this);
                if (this._canvas?.parentNode) this._canvas.parentNode.removeChild(this._canvas);
                if (this._tooltip?.parentNode) this._tooltip.parentNode.removeChild(this._tooltip);
                this._canvas = null;
                this._tooltip = null;
                this._map = null;
            },

            setState(next) {
                let dataChanged = false;
                if (next.mode !== undefined) {
                    const m = normalizeDensityMode(next.mode);
                    if (m !== this._mode) {
                        this._mode = m;
                        this._cachedKey = null;
                        this._hideTooltip();
                    }
                }
                if (next.residentsPoints !== undefined) {
                    this._residentsPoints = Array.isArray(next.residentsPoints) ? next.residentsPoints : [];
                    dataChanged = true;
                }
                if (next.jobsPoints !== undefined) {
                    this._jobsPoints = Array.isArray(next.jobsPoints) ? next.jobsPoints : [];
                    dataChanged = true;
                }
                if (next.residentsEnabled !== undefined) {
                    if (Boolean(next.residentsEnabled) !== this._residentsEnabled) {
                        this._residentsEnabled = Boolean(next.residentsEnabled);
                        dataChanged = true;
                    }
                }
                if (next.jobsEnabled !== undefined) {
                    if (Boolean(next.jobsEnabled) !== this._jobsEnabled) {
                        this._jobsEnabled = Boolean(next.jobsEnabled);
                        dataChanged = true;
                    }
                }
                if (next.areasGeoJson !== undefined) {
                    this._preparedAreas = prepareAreaFeatures(next.areasGeoJson);
                    this._areasVersion += 1;
                    this._cachedKey = null;
                }
                if (next.locale !== undefined) this._locale = next.locale;
                if (next.isAreaLoaded !== undefined) {
                    this._isAreaLoaded = next.isAreaLoaded;
                    dataChanged = true;
                }
                if (dataChanged) {
                    this._dataVersion += 1;
                    this._cachedKey = null;
                }
                if (this._canvas) this._canvas.dataset.densityMode = this._mode;
                if (this._map) this._reset();
                return this;
            },

            redraw() {
                if (this._map) this._draw();
                return this;
            },

            _hideTooltip() {
                this._hoveredAreaId = null;
                if (this._tooltip) this._tooltip.hidden = true;
            },

            _onMouseOut() {
                if (this._hoveredAreaId !== null) {
                    this._hideTooltip();
                    this._draw();
                }
            },

            _onMouseMove(e) {
                if (this._mode !== 'areas' || !this._map || !this._tooltip) return;
                const areas = this._cachedData?.areas;
                if (!areas?.length || !e?.latlng) {
                    this._hideTooltip();
                    return;
                }
                let hit = null;
                for (let i = 0; i < areas.length; i += 1) {
                    if (pointInPreparedArea(e.latlng.lng, e.latlng.lat, areas[i])) {
                        hit = areas[i];
                        break;
                    }
                }
                const prevId = this._hoveredAreaId;
                if (!hit) {
                    if (prevId !== null) {
                        this._hideTooltip();
                        this._draw();
                    }
                    return;
                }
                this._hoveredAreaId = hit.id;
                if (prevId !== hit.id) this._draw();

                const pt = e.containerPoint;
                const size = this._map.getSize();
                const html = this._formatTooltip
                    ? this._formatTooltip(hit, {
                        residentsEnabled: this._residentsEnabled,
                        jobsEnabled: this._jobsEnabled,
                        locale: this._locale,
                    })
                    : `<strong>${hit.name}</strong>`;
                this._tooltip.innerHTML = html;
                this._tooltip.hidden = false;
                const left = Math.min(size.x - 210, Math.max(12, pt.x + 14));
                const top = Math.min(size.y - 100, Math.max(12, pt.y - 14));
                this._tooltip.style.setProperty('--tip-x', `${Math.round(left)}px`);
                this._tooltip.style.setProperty('--tip-y', `${Math.round(top)}px`);
            },

            _onZoom() {
                if (!this._map) return;
                applyCanvasZoomTransform(
                    L, this._map, this._canvas,
                    this._paintedCenter, this._paintedZoom, this._padding,
                    this._map.getCenter(), this._map.getZoom(),
                );
            },

            _animateZoom(e) {
                applyCanvasZoomTransform(
                    L, this._map, this._canvas,
                    this._paintedCenter, this._paintedZoom, this._padding,
                    e.center, e.zoom,
                );
            },

            _reset() {
                if (!this._map || !this._canvas) return;
                if (this._map._animatingZoom && this._paintedCenter) return;
                const size = this._map.getSize();
                const dpr = Math.min(window.devicePixelRatio || 1, 2);
                const padX = Math.round(size.x * this._padding);
                const padY = Math.round(size.y * this._padding);
                const canvasW = size.x + padX * 2;
                const canvasH = size.y + padY * 2;
                const topLeft = this._map.containerPointToLayerPoint([-padX, -padY]).round();
                this._paintedCenter = this._map.getCenter();
                this._paintedZoom = this._map.getZoom();
                L.DomUtil.setPosition(this._canvas, topLeft);
                this._canvas.style.width = `${canvasW}px`;
                this._canvas.style.height = `${canvasH}px`;
                const w = Math.max(1, Math.round(canvasW * dpr));
                const h = Math.max(1, Math.round(canvasH * dpr));
                if (this._canvas.width !== w || this._canvas.height !== h) {
                    this._canvas.width = w;
                    this._canvas.height = h;
                }
                this._dpr = dpr;
                this._size = size;
                this._pad = { x: padX, y: padY };
                this._draw();
            },

            _activePoints() {
                return {
                    res: this._residentsEnabled ? this._residentsPoints : [],
                    job: this._jobsEnabled ? this._jobsPoints : [],
                };
            },

            _draw() {
                if (!this._map || !this._canvas) return;
                const ctx = this._canvas.getContext('2d');
                if (!ctx) return;
                const dpr = this._dpr || 1;
                const { x: width, y: height } = this._size || this._map.getSize();
                const padX = this._pad?.x || 0;
                const padY = this._pad?.y || 0;
                ctx.setTransform(dpr, 0, 0, dpr, padX * dpr, padY * dpr);
                ctx.clearRect(-padX, -padY, width + padX * 2, height + padY * 2);

                const { res, job } = this._activePoints();
                if (!res.length && !job.length) return;

                const zoom = this._map.getZoom();
                const centerLat = this._map.getCenter().lat;
                const palettes = readCssPalettes();

                if (this._mode === 'bubbles') {
                    this._drawBubbles(ctx, res, job, zoom, centerLat, width, height, palettes);
                } else if (this._mode === 'hexes') {
                    this._drawHexes(ctx, res, job, zoom, centerLat, width, height, palettes);
                } else if (this._mode === 'balance') {
                    this._drawBalanceHexes(ctx, res, job, zoom, centerLat, width, height, palettes);
                } else if (this._mode === 'dots') {
                    this._drawDots(ctx, res, job, zoom, centerLat, width, height, palettes);
                } else if (this._mode === 'areas') {
                    this._drawAreas(ctx, res, job, zoom, width, height, palettes);
                } else if (this._mode === 'contours') {
                    this._drawContours(ctx, res, job, zoom, width, height, palettes);
                }

                // In all modes (including heatmap overlay), show per-building counts at z >= 17.
                if (zoom >= BUILDING_LABELS_MIN_ZOOM) {
                    this._drawBuildingLabels(ctx, res, job, zoom, width, height, palettes);
                }
            },

            _drawHexes(ctx, res, job, zoom, centerLat, width, height, palettes) {
                const both = this._residentsEnabled && this._jobsEnabled;
                const cacheKey = `hex:${this._dataVersion}:${Math.floor(zoom)}:${Math.round(centerLat * 10)}`;
                if (this._cachedKey !== cacheKey || !this._cachedData) {
                    this._cachedData = {
                        res: res.length ? aggregateHexes(res, zoom, centerLat) : null,
                        job: job.length ? aggregateHexes(job, zoom, centerLat) : null,
                    };
                    this._cachedKey = cacheKey;
                }
                const map = this._map;
                const isBuildingZoom = zoom >= BUILDING_LABELS_MIN_ZOOM;
                const drawField = (agg, field, fillAlpha, showLabels) => {
                    if (!agg?.cells?.length) return;
                    const palette = palettes[field];
                    let measuredDiameterPx = 0;
                    ctx.lineWidth = 0.8;
                    ctx.strokeStyle = palette.hexStroke;

                    for (let i = 0; i < agg.cells.length; i += 1) {
                        const cell = agg.cells[i];
                        const centerPt = map.latLngToContainerPoint([cell.lat, cell.lng]);
                        const marginX = (this._pad?.x || 0) + 80;
                        const marginY = (this._pad?.y || 0) + 80;
                        if (centerPt.x < -marginX || centerPt.x > width + marginX || centerPt.y < -marginY || centerPt.y > height + marginY) {
                            continue;
                        }
                        const pts = new Array(6);
                        for (let k = 0; k < 6; k += 1) {
                            pts[k] = map.latLngToContainerPoint([cell.vertices[k].lat, cell.vertices[k].lng]);
                        }
                        if (!measuredDiameterPx) {
                            measuredDiameterPx = Math.hypot(pts[0].x - pts[3].x, pts[0].y - pts[3].y);
                        }
                        const cls = densityClassIndex(cell.densityPerKm2, field);
                        ctx.beginPath();
                        ctx.moveTo(pts[0].x, pts[0].y);
                        for (let k = 1; k < 6; k += 1) ctx.lineTo(pts[k].x, pts[k].y);
                        ctx.closePath();
                        ctx.globalAlpha = fillAlpha;
                        ctx.fillStyle = palette.ramp[cls] || palette.ramp[palette.ramp.length - 1];
                        ctx.fill();
                        ctx.globalAlpha = 1;
                        ctx.stroke();

                        if (showLabels && !isBuildingZoom && measuredDiameterPx >= 38 && cell.sum >= 5) {
                            const text = formatCompactCount(cell.sum, this._locale);
                            ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
                            ctx.textAlign = 'center';
                            ctx.textBaseline = 'middle';
                            ctx.fillStyle = cls >= 4 ? 'rgba(255, 255, 255, 0.94)' : 'rgba(15, 23, 42, 0.82)';
                            ctx.fillText(text, centerPt.x, centerPt.y);
                        }
                    }
                };

                const alpha = isBuildingZoom ? 0.32 : both ? 0.56 : 0.74;
                if (this._cachedData.res) {
                    ctx.globalCompositeOperation = 'source-over';
                    drawField(this._cachedData.res, 'residents', alpha, !both);
                }
                if (this._cachedData.job) {
                    ctx.globalCompositeOperation = both ? 'multiply' : 'source-over';
                    drawField(this._cachedData.job, 'jobs', alpha, !both);
                }
                ctx.globalCompositeOperation = 'source-over';
                ctx.globalAlpha = 1;
            },

            _drawBalanceHexes(ctx, res, job, zoom, centerLat, width, height, palettes) {
                const cacheKey = `bal:${this._dataVersion}:${Math.floor(zoom)}:${Math.round(centerLat * 10)}`;
                if (this._cachedKey !== cacheKey || !this._cachedData) {
                    this._cachedData = aggregateBalanceHexes(res, job, zoom, centerLat);
                    this._cachedKey = cacheKey;
                }
                const { cells } = this._cachedData;
                const map = this._map;
                const isBuildingZoom = zoom >= BUILDING_LABELS_MIN_ZOOM;
                let measuredDiameterPx = 0;

                ctx.lineWidth = 0.75;
                ctx.strokeStyle = palettes.residents.hexStroke;

                const marginX = (this._pad?.x || 0) + 80;
                const marginY = (this._pad?.y || 0) + 80;
                for (let i = 0; i < cells.length; i += 1) {
                    const cell = cells[i];
                    const centerPt = map.latLngToContainerPoint([cell.lat, cell.lng]);
                    if (centerPt.x < -marginX || centerPt.x > width + marginX || centerPt.y < -marginY || centerPt.y > height + marginY) {
                        continue;
                    }
                    const pts = new Array(6);
                    for (let k = 0; k < 6; k += 1) {
                        pts[k] = map.latLngToContainerPoint([cell.vertices[k].lat, cell.vertices[k].lng]);
                    }
                    if (!measuredDiameterPx) {
                        measuredDiameterPx = Math.hypot(pts[0].x - pts[3].x, pts[0].y - pts[3].y);
                    }
                    const alpha = balanceAlphaForDensity(cell.densityPerKm2) * (isBuildingZoom ? 0.48 : 1);
                    ctx.beginPath();
                    ctx.moveTo(pts[0].x, pts[0].y);
                    for (let k = 1; k < 6; k += 1) ctx.lineTo(pts[k].x, pts[k].y);
                    ctx.closePath();
                    ctx.globalAlpha = alpha;
                    ctx.fillStyle = balanceColorForShare(cell.jobShare, palettes.balanceStops);
                    ctx.fill();
                    ctx.globalAlpha = isBuildingZoom ? 0.4 : 0.7;
                    ctx.stroke();

                    if (!isBuildingZoom && measuredDiameterPx >= 42 && cell.total >= 10) {
                        const text = formatCompactCount(cell.total, this._locale);
                        ctx.globalAlpha = 0.92;
                        ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.fillStyle = alpha > 0.58 && (cell.jobShare < 0.3 || cell.jobShare > 0.7)
                            ? 'rgba(255, 255, 255, 0.95)'
                            : 'rgba(15, 23, 42, 0.86)';
                        ctx.fillText(text, centerPt.x, centerPt.y);
                    }
                }
                ctx.globalAlpha = 1;
            },

            _drawBubbles(ctx, res, job, zoom, centerLat, width, height, palettes) {
                const both = this._residentsEnabled && this._jobsEnabled;
                const isBuildingZoom = zoom >= BUILDING_LABELS_MIN_ZOOM;
                const map = this._map;

                if (both) {
                    const cacheKey = `piebub:${this._dataVersion}:${Math.floor(zoom)}:${Math.round(centerLat * 10)}`;
                    if (this._cachedKey !== cacheKey || !this._cachedData) {
                        this._cachedData = aggregateDualBubbles(res, job, zoom, centerLat);
                        this._cachedKey = cacheKey;
                    }
                    const { bubbles } = this._cachedData;
                    const fillAlpha = isBuildingZoom ? 0.34 : 0.64;
                    const padX = this._pad?.x || 0;
                    const padY = this._pad?.y || 0;
                    for (let i = 0; i < bubbles.length; i += 1) {
                        const b = bubbles[i];
                        const pt = map.latLngToContainerPoint([b.lat, b.lng]);
                        const r = b.radiusPx;
                        if (pt.x + r < -padX || pt.x - r > width + padX || pt.y + r < -padY || pt.y - r > height + padY) continue;

                        if (b.jobSum <= 0 || b.resSum <= 0) {
                            const pal = b.jobSum > 0 ? palettes.jobs : palettes.residents;
                            ctx.beginPath();
                            ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
                            ctx.globalAlpha = fillAlpha;
                            ctx.fillStyle = pal.bubbleFill;
                            ctx.fill();
                            ctx.globalAlpha = isBuildingZoom ? 0.45 : 0.72;
                            ctx.lineWidth = 0.9;
                            ctx.strokeStyle = pal.bubbleStroke;
                            ctx.stroke();
                        } else {
                            const start = -Math.PI / 2;
                            const resAngle = (b.resSum / b.total) * Math.PI * 2;
                            ctx.globalAlpha = fillAlpha;
                            ctx.beginPath();
                            ctx.moveTo(pt.x, pt.y);
                            ctx.arc(pt.x, pt.y, r, start, start + resAngle);
                            ctx.closePath();
                            ctx.fillStyle = palettes.residents.bubbleFill;
                            ctx.fill();

                            ctx.beginPath();
                            ctx.moveTo(pt.x, pt.y);
                            ctx.arc(pt.x, pt.y, r, start + resAngle, start + Math.PI * 2);
                            ctx.closePath();
                            ctx.fillStyle = palettes.jobs.bubbleFill;
                            ctx.fill();

                            ctx.globalAlpha = isBuildingZoom ? 0.45 : 0.72;
                            ctx.lineWidth = 0.9;
                            ctx.strokeStyle = 'rgba(15, 23, 42, 0.42)';
                            ctx.beginPath();
                            ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
                            ctx.stroke();
                        }
                    }
                    ctx.globalAlpha = 1;
                    return;
                }

                const field = this._jobsEnabled ? 'jobs' : 'residents';
                const pts = field === 'jobs' ? job : res;
                const cacheKey = `bub:${field}:${this._dataVersion}:${Math.floor(zoom)}:${Math.round(centerLat * 10)}`;
                if (this._cachedKey !== cacheKey || !this._cachedData) {
                    this._cachedData = aggregateBubbles(pts, zoom, centerLat, field);
                    this._cachedKey = cacheKey;
                }
                const { bubbles } = this._cachedData;
                const pal = palettes[field];
                ctx.lineWidth = 0.9;
                const padX = this._pad?.x || 0;
                const padY = this._pad?.y || 0;
                for (let i = 0; i < bubbles.length; i += 1) {
                    const b = bubbles[i];
                    const pt = map.latLngToContainerPoint([b.lat, b.lng]);
                    const r = b.radiusPx;
                    if (pt.x + r < -padX || pt.x - r > width + padX || pt.y + r < -padY || pt.y - r > height + padY) continue;
                    ctx.beginPath();
                    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
                    ctx.globalAlpha = isBuildingZoom ? 0.3 : 0.48;
                    ctx.fillStyle = pal.bubbleFill;
                    ctx.fill();
                    ctx.globalAlpha = isBuildingZoom ? 0.45 : 0.68;
                    ctx.strokeStyle = pal.bubbleStroke;
                    ctx.stroke();
                }
                ctx.globalAlpha = 1;
            },

            _drawDots(ctx, res, job, zoom, centerLat, width, height, palettes) {
                const cacheKey = `dots:${this._dataVersion}:${Math.floor(zoom)}:${Math.round(centerLat * 10)}`;
                if (this._cachedKey !== cacheKey || !this._cachedData) {
                    this._cachedData = generateDensityDots(res, job, zoom, centerLat);
                    this._cachedKey = cacheKey;
                }
                const { dots } = this._cachedData;
                const map = this._map;
                const r = zoom >= 16 ? 2.4 : zoom >= 14 ? 2.0 : 1.65;
                const alpha = zoom >= BUILDING_LABELS_MIN_ZOOM ? 0.68 : 0.88;

                const padX = (this._pad?.x || 0) + 6;
                const padY = (this._pad?.y || 0) + 6;
                ctx.globalAlpha = alpha;
                for (let i = 0; i < dots.length; i += 1) {
                    const d = dots[i];
                    const pt = map.latLngToContainerPoint([d.lat, d.lng]);
                    if (pt.x < -padX || pt.x > width + padX || pt.y < -padY || pt.y > height + padY) continue;
                    ctx.beginPath();
                    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
                    ctx.fillStyle = d.field === 'jobs' ? palettes.jobs.dotColor : palettes.residents.dotColor;
                    ctx.fill();
                }
                ctx.globalAlpha = 1;
            },

            _drawAreas(ctx, res, job, zoom, width, height, palettes) {
                if (!this._preparedAreas.length) return;
                const both = this._residentsEnabled && this._jobsEnabled;
                const cacheKey = `areas:${this._dataVersion}:${this._areasVersion}`;
                if (this._cachedKey !== cacheKey || !this._cachedData) {
                    this._cachedData = {
                        areas: aggregateAreas(this._preparedAreas, res, job, this._isAreaLoaded),
                    };
                    this._cachedKey = cacheKey;
                }
                const { areas } = this._cachedData;
                const map = this._map;
                const isBuildingZoom = zoom >= BUILDING_LABELS_MIN_ZOOM;
                const singleField = this._jobsEnabled ? 'jobs' : 'residents';
                const singlePalette = palettes[singleField];

                for (let i = 0; i < areas.length; i += 1) {
                    const area = areas[i];
                    const isHovered = this._hoveredAreaId === area.id;
                    const value = both ? area.total : (singleField === 'jobs' ? area.jobSum : area.resSum);
                    const density = both ? area.totalDensity : (singleField === 'jobs' ? area.jobDensity : area.resDensity);

                    ctx.beginPath();
                    for (let p = 0; p < area.polygons.length; p += 1) {
                        const poly = area.polygons[p];
                        for (let rIdx = 0; rIdx < poly.length; rIdx += 1) {
                            const ring = poly[rIdx];
                            for (let k = 0; k < ring.length; k += 1) {
                                const pt = map.latLngToContainerPoint([ring[k][1], ring[k][0]]);
                                if (k === 0) ctx.moveTo(pt.x, pt.y);
                                else ctx.lineTo(pt.x, pt.y);
                            }
                            ctx.closePath();
                        }
                    }

                    if (area.loaded && value > 0) {
                        if (both) {
                            ctx.fillStyle = balanceColorForShare(area.jobShare, palettes.balanceStops);
                            ctx.globalAlpha = balanceAlphaForDensity(density) * (isBuildingZoom ? 0.36 : 0.78);
                        } else {
                            const cls = densityClassIndex(density, singleField);
                            ctx.fillStyle = singlePalette.ramp[cls] || singlePalette.ramp[singlePalette.ramp.length - 1];
                            ctx.globalAlpha = isBuildingZoom ? 0.28 : 0.64;
                        }
                        ctx.fill('evenodd');
                    }

                    ctx.globalAlpha = isHovered ? 0.95 : 0.42;
                    ctx.lineWidth = isHovered ? 2.2 : 0.9;
                    ctx.strokeStyle = isHovered ? '#0f172a' : 'rgba(15, 23, 42, 0.55)';
                    ctx.stroke();
                }

                // Draw area totals at mid-zoom when polygons are big enough and not yet at building zoom.
                if (zoom >= 13 && !isBuildingZoom) {
                    ctx.globalAlpha = 0.92;
                    ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    for (let i = 0; i < areas.length; i += 1) {
                        const area = areas[i];
                        const value = both ? area.total : (singleField === 'jobs' ? area.jobSum : area.resSum);
                        if (!area.loaded || !(value >= 50)) continue;
                        const pt = map.latLngToContainerPoint([area.labelLat, area.labelLng]);
                        if (pt.x < 10 || pt.x > width - 10 || pt.y < 10 || pt.y > height - 10) continue;
                        const text = formatCompactCount(value, this._locale);
                        ctx.lineWidth = 3;
                        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
                        ctx.strokeText(text, pt.x, pt.y);
                        ctx.fillStyle = '#0f172a';
                        ctx.fillText(text, pt.x, pt.y);
                    }
                }
                ctx.globalAlpha = 1;
            },

            _drawContours(ctx, res, job, zoom, width, height, palettes) {
                const map = this._map;
                const both = this._residentsEnabled && this._jobsEnabled;
                const modeKey = both ? 'both' : (this._jobsEnabled ? 'jobs' : 'residents');
                const b = map.getBounds();
                const boundsObj = {
                    west: b.getWest(),
                    east: b.getEast(),
                    south: b.getSouth(),
                    north: b.getNorth(),
                };
                const bKey = `${boundsObj.west.toFixed(3)},${boundsObj.south.toFixed(3)},${boundsObj.east.toFixed(3)},${boundsObj.north.toFixed(3)}`;
                const cacheKey = `cnt:${modeKey}:${this._dataVersion}:${Math.floor(zoom)}:${bKey}`;
                if (this._cachedKey !== cacheKey || !this._cachedData) {
                    const combined = both ? res.concat(job) : (this._jobsEnabled ? job : res);
                    this._cachedData = computeDensityContours(combined, boundsObj, zoom, modeKey);
                    this._cachedKey = cacheKey;
                }
                const { cols, rows, values, thresholds, levels, paddedBounds } = this._cachedData;
                if (!cols || !rows) return;

                const strokeColor = both
                    ? palettes.contourBoth
                    : (this._jobsEnabled ? palettes.jobs.contourColor : palettes.residents.contourColor);
                const isBuildingZoom = zoom >= BUILDING_LABELS_MIN_ZOOM;

                // Subtle translucent stepped band fill so core transit corridors pop while basemap stays open.
                const dLng = (paddedBounds.east - paddedBounds.west) / cols;
                const dLat = (paddedBounds.north - paddedBounds.south) / rows;
                ctx.fillStyle = strokeColor;
                const bandAlpha = isBuildingZoom ? 0.035 : 0.07;
                const padX = (this._pad?.x || 0) + 20;
                const padY = (this._pad?.y || 0) + 20;
                for (let y = 0; y < rows; y += 1) {
                    const latTop = paddedBounds.north - y * dLat;
                    const latBot = paddedBounds.north - (y + 1) * dLat;
                    const y0 = map.latLngToContainerPoint([latTop, paddedBounds.west]).y;
                    const y1 = map.latLngToContainerPoint([latBot, paddedBounds.west]).y;
                    const cellH = Math.ceil(Math.abs(y1 - y0)) + 1;
                    if (y1 < -padY || y0 > height + padY) continue;
                    for (let x = 0; x < cols; x += 1) {
                        const v = values[y * cols + x];
                        if (v < thresholds[0]) continue;
                        let band = 1;
                        for (let t = 1; t < thresholds.length; t += 1) {
                            if (v >= thresholds[t]) band += 1;
                        }
                        const lngL = paddedBounds.west + x * dLng;
                        const lngR = paddedBounds.west + (x + 1) * dLng;
                        const x0 = map.latLngToContainerPoint([latTop, lngL]).x;
                        const x1 = map.latLngToContainerPoint([latTop, lngR]).x;
                        if (x1 < -padX || x0 > width + padX) continue;
                        ctx.globalAlpha = band * bandAlpha;
                        ctx.fillRect(x0, y0, Math.ceil(x1 - x0) + 1, cellH);
                    }
                }

                // Crisp white-cased contour isolines + inline threshold badge per ring level.
                for (let idx = 0; idx < levels.length; idx += 1) {
                    const { threshold, segments } = levels[idx];
                    if (!segments.length) continue;
                    const lw = 1.15 + idx * 0.38;

                    ctx.beginPath();
                    let labelCandidate = null;
                    let bestScore = Infinity;
                    const cx = width * 0.5;
                    const cy = height * 0.5;

                    for (let i = 0; i < segments.length; i += 1) {
                        const p0 = map.latLngToContainerPoint(segments[i][0]);
                        const p1 = map.latLngToContainerPoint(segments[i][1]);
                        ctx.moveTo(p0.x, p0.y);
                        ctx.lineTo(p1.x, p1.y);

                        const mx = (p0.x + p1.x) * 0.5;
                        const my = (p0.y + p1.y) * 0.5;
                        if (mx > 40 && mx < width - 40 && my > 40 && my < height - 40) {
                            const score = Math.hypot(mx - cx, my - cy) + idx * 35;
                            if (score < bestScore && Math.abs(mx - cx) > idx * 14) {
                                bestScore = score;
                                labelCandidate = { x: mx, y: my };
                            }
                        }
                    }
                    ctx.globalAlpha = 0.72;
                    ctx.lineWidth = lw + 1.8;
                    ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
                    ctx.stroke();

                    ctx.globalAlpha = 0.82 + idx * 0.05;
                    ctx.lineWidth = lw;
                    ctx.strokeStyle = strokeColor;
                    ctx.stroke();

                    if (labelCandidate && !isBuildingZoom) {
                        const tag = `${formatCompactCount(threshold, this._locale)}/km²`;
                        ctx.font = '700 9.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
                        const tw = ctx.measureText(tag).width + 8;
                        const th = 14;
                        ctx.globalAlpha = 0.92;
                        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
                        ctx.fillRect(labelCandidate.x - tw * 0.5, labelCandidate.y - th * 0.5, tw, th);
                        ctx.strokeStyle = strokeColor;
                        ctx.lineWidth = 1;
                        ctx.strokeRect(labelCandidate.x - tw * 0.5, labelCandidate.y - th * 0.5, tw, th);
                        ctx.fillStyle = strokeColor;
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.fillText(tag, labelCandidate.x, labelCandidate.y + 0.5);
                    }
                }
                ctx.globalAlpha = 1;
            },

            _drawBuildingLabels(ctx, res, job, zoom, width, height, palettes) {
                if (this._cachedLabelsVersion !== this._dataVersion) {
                    this._cachedLabels = aggregateBuildingLabels(res, job);
                    this._cachedLabelsVersion = this._dataVersion;
                }
                const items = this._cachedLabels;
                if (!items.length) return;
                const map = this._map;
                const fontSize = zoom >= 18 ? 11.5 : 10.5;
                ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
                ctx.textBaseline = 'middle';
                ctx.lineJoin = 'round';

                const placed = [];
                const pad = 3;
                const lh = fontSize + 2;

                for (let i = 0; i < items.length; i += 1) {
                    const b = items[i];
                    const pt = map.latLngToContainerPoint([b.lat, b.lng]);
                    if (pt.x < -30 || pt.x > width + 30 || pt.y < -20 || pt.y > height + 20) continue;

                    const hasRes = b.residents >= 1;
                    const hasJob = b.jobs >= 1;
                    const resText = hasRes ? String(Math.round(b.residents)) : '';
                    const jobText = hasJob ? String(Math.round(b.jobs)) : '';
                    const fullText = hasRes && hasJob ? `${resText}/${jobText}` : (resText || jobText);
                    const lw = ctx.measureText(fullText).width;
                    const x0 = pt.x - lw * 0.5 - pad;
                    const y0 = pt.y - lh * 0.5 - pad;
                    const x1 = pt.x + lw * 0.5 + pad;
                    const y1 = pt.y + lh * 0.5 + pad;

                    let collides = false;
                    for (let p = 0; p < placed.length; p += 1) {
                        const o = placed[p];
                        if (x0 < o[2] && x1 > o[0] && y0 < o[3] && y1 > o[1]) {
                            collides = true;
                            break;
                        }
                    }
                    if (collides) continue;
                    placed.push([x0, y0, x1, y1]);

                    ctx.lineWidth = 3.2;
                    ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
                    if (hasRes && hasJob) {
                        const wRes = ctx.measureText(resText).width;
                        const wSep = ctx.measureText('/').width;
                        const startX = pt.x - lw * 0.5;
                        ctx.textAlign = 'left';
                        ctx.strokeText(fullText, startX, pt.y);
                        ctx.fillStyle = palettes.residents.labelColor;
                        ctx.fillText(resText, startX, pt.y);
                        ctx.fillStyle = '#64748b';
                        ctx.fillText('/', startX + wRes, pt.y);
                        ctx.fillStyle = palettes.jobs.labelColor;
                        ctx.fillText(jobText, startX + wRes + wSep, pt.y);
                    } else {
                        ctx.textAlign = 'center';
                        ctx.strokeText(fullText, pt.x, pt.y);
                        ctx.fillStyle = hasJob ? palettes.jobs.labelColor : palettes.residents.labelColor;
                        ctx.fillText(fullText, pt.x, pt.y);
                    }
                }
            },
        });
        return new DensityCompositeLayer(options);
    }

    return Object.freeze({
        DENSITY_MODES,
        DEFAULT_DENSITY_MODE,
        BUILDING_LABELS_MIN_ZOOM,
        HEX_BREAKS_PER_KM2,
        CONTOUR_THRESHOLDS_PER_KM2,
        normalizeDensityMode,
        hexWidthMetersForZoom,
        hexAreaKm2,
        bubbleClusterMetersForZoom,
        bubbleRadiusPx,
        dotUnitForZoom,
        densityClassIndex,
        balanceColorForShare,
        balanceAlphaForDensity,
        aggregateHexes,
        aggregateBalanceHexes,
        aggregateBubbles,
        aggregateDualBubbles,
        generateDensityDots,
        prepareAreaFeatures,
        aggregateAreas,
        computeDensityContours,
        aggregateBuildingLabels,
        formatCompactCount,
        applyCanvasZoomTransform,
        patchHeatLayerZoomSync,
        createDensityCompositeLayer,
    });
});
