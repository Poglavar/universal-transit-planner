// Pure aggregation math and Leaflet Canvas renderer for the Residents & Jobs
// density display modes (heatmap, proportional bubbles, and equal-area hexes).
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__densityLayer = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const DENSITY_MODES = Object.freeze(['heatmap', 'bubbles', 'hexes']);
    const DEFAULT_DENSITY_MODE = 'heatmap';
    const EARTH_RADIUS_M = 6378137;
    const SQRT3 = Math.sqrt(3);
    const MAX_MERCATOR_LAT = 85.05112878;

    const HEX_BREAKS_PER_KM2 = Object.freeze({
        residents: Object.freeze([600, 1800, 4000, 7500, 12000, 18000]),
        jobs: Object.freeze([400, 1200, 3000, 6500, 12000, 22000]),
    });

    const FALLBACK_PALETTES = Object.freeze({
        residents: Object.freeze({
            ramp: Object.freeze(['#dffaf5', '#a8ece2', '#64d8cd', '#22b8c2', '#0093b0', '#006f96', '#00496e']),
            bubbleFill: '#00a6be',
            bubbleStroke: '#005b7a',
            hexStroke: 'rgba(15, 23, 42, 0.14)',
        }),
        jobs: Object.freeze({
            ramp: Object.freeze(['#ffe2ec', '#ffb8d0', '#f784b2', '#ea4c97', '#d1247d', '#a61162', '#730743']),
            bubbleFill: '#e23191',
            bubbleStroke: '#8d0e54',
            hexStroke: 'rgba(15, 23, 42, 0.14)',
        }),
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
            const vertices = new Array(6);
            for (let k = 0; k < 6; k += 1) {
                const angle = ((60 * k + 30) * Math.PI) / 180;
                const vx = cx + sizeMerc * Math.cos(angle);
                const vy = cy + sizeMerc * Math.sin(angle);
                vertices[k] = mercatorToLatLng(vx, vy);
            }
            cells.push({
                q: cell.q,
                r: cell.r,
                lat: center.lat,
                lng: center.lng,
                sum: cell.sum,
                count: cell.count,
                densityPerKm2: cell.sum / areaKm2,
                vertices,
            });
        }
        return { widthM, areaKm2, sizeMerc, cells };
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
        const isJobs = field === 'jobs';
        let ref;
        let baseR;
        let minR;
        let maxR;
        if (zoom >= 15) {
            ref = isJobs ? 180 : 120;
            baseR = 14;
            minR = 2.6;
            maxR = 28;
        } else if (zoom >= 14) {
            ref = isJobs ? 600 : 450;
            baseR = 16;
            minR = 3;
            maxR = 30;
        } else if (zoom >= 13) {
            ref = isJobs ? 1800 : 1400;
            baseR = 18;
            minR = 3;
            maxR = 32;
        } else {
            ref = isJobs ? 5000 : 4000;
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

        // Draw larger bubbles underneath smaller ones so smaller peaks remain visible.
        bubbles.sort((a, b) => b.sum - a.sum);
        return { clusterM, bubbles };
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

    function readCssPalette(field) {
        const fb = FALLBACK_PALETTES[field] || FALLBACK_PALETTES.residents;
        if (typeof window === 'undefined' || !window.getComputedStyle || !document?.documentElement) {
            return fb;
        }
        const css = window.getComputedStyle(document.documentElement);
        const readVar = (name, fallback) => {
            const val = css.getPropertyValue(name).trim();
            return val || fallback;
        };
        const prefix = `--density-${field}`;
        return {
            ramp: fb.ramp.map((c, idx) => readVar(`${prefix}-${idx + 1}`, c)),
            bubbleFill: readVar(`${prefix}-bubble`, fb.bubbleFill),
            bubbleStroke: readVar(`${prefix}-stroke`, fb.bubbleStroke),
            hexStroke: readVar('--density-hex-stroke', fb.hexStroke),
        };
    }

    function createDensityCanvasLayer(L, options) {
        const DensityCanvasLayer = L.Layer.extend({
            initialize(opts) {
                this._field = opts.field;
                this._mode = normalizeDensityMode(opts.mode);
                this._points = Array.isArray(opts.points) ? opts.points : [];
                this._locale = opts.locale || 'en';
                this._showHexLabels = opts.showHexLabels || (() => false);
                this._cachedKey = null;
                this._cachedData = null;
            },

            onAdd(map) {
                this._map = map;
                const canvas = L.DomUtil.create('canvas', 'leaflet-density-canvas leaflet-layer');
                if (map.options.zoomAnimation && L.Browser.any3d) {
                    L.DomUtil.addClass(canvas, 'leaflet-zoom-animated');
                }
                canvas.dataset.density = this._field;
                canvas.dataset.densityMode = this._mode;
                this._canvas = canvas;
                map.getPanes().overlayPane.appendChild(canvas);
                map.on('moveend zoomend resize', this._reset, this);
                if (map.options.zoomAnimation && L.Browser.any3d) {
                    map.on('zoomanim', this._animateZoom, this);
                }
                this._reset();
            },

            onRemove(map) {
                map.off('moveend zoomend resize', this._reset, this);
                map.off('zoomanim', this._animateZoom, this);
                if (this._canvas?.parentNode) this._canvas.parentNode.removeChild(this._canvas);
                this._canvas = null;
                this._map = null;
            },

            setPoints(points) {
                this._points = Array.isArray(points) ? points : [];
                this._cachedKey = null;
                if (this._map) this._reset();
                return this;
            },

            setMode(mode) {
                this._mode = normalizeDensityMode(mode);
                this._cachedKey = null;
                if (this._canvas) this._canvas.dataset.densityMode = this._mode;
                if (this._map) this._reset();
                return this;
            },

            redraw() {
                if (this._map) this._draw();
                return this;
            },

            _animateZoom(e) {
                if (!this._canvas || !this._map) return;
                const scale = this._map.getZoomScale(e.zoom);
                const offset = this._map._getCenterOffset(e.center)._multiplyBy(-scale)._add(this._map._getMapPanePos());
                L.DomUtil.setTransform(this._canvas, offset, scale);
            },

            _reset() {
                if (!this._map || !this._canvas) return;
                const size = this._map.getSize();
                const dpr = Math.min(window.devicePixelRatio || 1, 2);
                const topLeft = this._map.containerPointToLayerPoint([0, 0]);
                L.DomUtil.setPosition(this._canvas, topLeft);
                this._canvas.style.width = `${size.x}px`;
                this._canvas.style.height = `${size.y}px`;
                const w = Math.max(1, Math.round(size.x * dpr));
                const h = Math.max(1, Math.round(size.y * dpr));
                if (this._canvas.width !== w || this._canvas.height !== h) {
                    this._canvas.width = w;
                    this._canvas.height = h;
                }
                this._dpr = dpr;
                this._size = size;
                this._draw();
            },

            _draw() {
                if (!this._map || !this._canvas) return;
                const ctx = this._canvas.getContext('2d');
                if (!ctx) return;
                const dpr = this._dpr || 1;
                const { x: width, y: height } = this._size || this._map.getSize();
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                ctx.clearRect(0, 0, width, height);
                if (!this._points.length) return;

                const zoom = this._map.getZoom();
                const centerLat = this._map.getCenter().lat;
                const palette = readCssPalette(this._field);

                if (this._mode === 'hexes') {
                    this._drawHexes(ctx, zoom, centerLat, width, height, palette);
                } else if (this._mode === 'bubbles') {
                    this._drawBubbles(ctx, zoom, centerLat, width, height, palette);
                }
            },

            _drawHexes(ctx, zoom, centerLat, width, height, palette) {
                const cacheKey = `hex:${Math.floor(zoom)}:${Math.round(centerLat * 10)}`;
                if (this._cachedKey !== cacheKey || !this._cachedData) {
                    this._cachedData = aggregateHexes(this._points, zoom, centerLat);
                    this._cachedKey = cacheKey;
                }
                const { cells } = this._cachedData;
                const map = this._map;
                const showLabels = Boolean(this._showHexLabels());
                const fillAlpha = showLabels ? 0.78 : 0.62;
                let measuredDiameterPx = 0;

                ctx.lineWidth = 0.8;
                ctx.strokeStyle = palette.hexStroke;

                for (let i = 0; i < cells.length; i += 1) {
                    const cell = cells[i];
                    const centerPt = map.latLngToContainerPoint([cell.lat, cell.lng]);
                    if (centerPt.x < -80 || centerPt.x > width + 80 || centerPt.y < -80 || centerPt.y > height + 80) {
                        continue;
                    }
                    const pts = new Array(6);
                    for (let k = 0; k < 6; k += 1) {
                        pts[k] = map.latLngToContainerPoint([cell.vertices[k].lat, cell.vertices[k].lng]);
                    }
                    if (!measuredDiameterPx) {
                        measuredDiameterPx = Math.hypot(pts[0].x - pts[3].x, pts[0].y - pts[3].y);
                    }
                    const cls = densityClassIndex(cell.densityPerKm2, this._field);
                    ctx.beginPath();
                    ctx.moveTo(pts[0].x, pts[0].y);
                    for (let k = 1; k < 6; k += 1) ctx.lineTo(pts[k].x, pts[k].y);
                    ctx.closePath();
                    ctx.globalAlpha = fillAlpha;
                    ctx.fillStyle = palette.ramp[cls] || palette.ramp[palette.ramp.length - 1];
                    ctx.fill();
                    ctx.globalAlpha = 1;
                    ctx.stroke();

                    if (showLabels && measuredDiameterPx >= 38 && cell.sum >= 5) {
                        const text = formatCompactCount(cell.sum, this._locale);
                        ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.fillStyle = cls >= 4 ? 'rgba(255, 255, 255, 0.94)' : 'rgba(15, 23, 42, 0.82)';
                        ctx.fillText(text, centerPt.x, centerPt.y);
                    }
                }
                ctx.globalAlpha = 1;
            },

            _drawBubbles(ctx, zoom, centerLat, width, height, palette) {
                const cacheKey = `bub:${Math.floor(zoom)}:${Math.round(centerLat * 10)}`;
                if (this._cachedKey !== cacheKey || !this._cachedData) {
                    this._cachedData = aggregateBubbles(this._points, zoom, centerLat, this._field);
                    this._cachedKey = cacheKey;
                }
                const { bubbles } = this._cachedData;
                const map = this._map;
                ctx.lineWidth = 0.9;

                for (let i = 0; i < bubbles.length; i += 1) {
                    const b = bubbles[i];
                    const pt = map.latLngToContainerPoint([b.lat, b.lng]);
                    const r = b.radiusPx;
                    if (pt.x + r < 0 || pt.x - r > width || pt.y + r < 0 || pt.y - r > height) continue;
                    ctx.beginPath();
                    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
                    ctx.globalAlpha = 0.44;
                    ctx.fillStyle = palette.bubbleFill;
                    ctx.fill();
                    ctx.globalAlpha = 0.62;
                    ctx.strokeStyle = palette.bubbleStroke;
                    ctx.stroke();
                }
                ctx.globalAlpha = 1;
            },
        });
        return new DensityCanvasLayer(options);
    }

    return Object.freeze({
        DENSITY_MODES,
        DEFAULT_DENSITY_MODE,
        HEX_BREAKS_PER_KM2,
        normalizeDensityMode,
        hexWidthMetersForZoom,
        hexAreaKm2,
        bubbleClusterMetersForZoom,
        bubbleRadiusPx,
        densityClassIndex,
        aggregateHexes,
        aggregateBubbles,
        formatCompactCount,
        createDensityCanvasLayer,
    });
});
