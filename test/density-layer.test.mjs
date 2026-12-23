import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../web/density-layer.js', import.meta.url), 'utf8');
const mod = { exports: {} };
const sandbox = { module: mod, exports: mod.exports, globalThis: {} };
vm.runInNewContext(source, sandbox);
const density = mod.exports;

test('normalizeDensityMode accepts all 7 display modes and defaults unknown values to heatmap', () => {
    for (const mode of ['heatmap', 'bubbles', 'hexes', 'balance', 'dots', 'areas', 'contours']) {
        assert.equal(density.normalizeDensityMode(mode), mode);
        assert.equal(density.normalizeDensityMode(` ${mode.toUpperCase()} `), mode);
    }
    assert.equal(density.normalizeDensityMode('unknown'), 'heatmap');
    assert.equal(density.normalizeDensityMode(null), 'heatmap');
});

test('aggregateHexes bins nearby buildings into stable equal-area hexagons and computes density per km²', () => {
    const pts = [
        { lat: 45.8131, lng: 15.9772, value: 120 },
        { lat: 45.81315, lng: 15.97725, value: 80 },
        { lat: 45.8300, lng: 16.0100, value: 50 },
        { lat: 45.8131, lng: 15.9772, value: 0 }, // ignored
    ];
    const result = density.aggregateHexes(pts, 13, 45.815);
    assert.equal(result.widthM, 200);
    assert.ok(Math.abs(result.areaKm2 - 0.034641) < 0.0005);
    assert.equal(result.cells.length, 2);

    const totalSum = result.cells.reduce((s, c) => s + c.sum, 0);
    assert.equal(totalSum, 250);
    const big = result.cells.find(c => c.sum === 200);
    assert.ok(big);
    assert.equal(big.count, 2);
    assert.equal(big.vertices.length, 6);
    assert.ok(Math.abs(big.densityPerKm2 - 200 / result.areaKm2) < 1e-6);

    const single = density.aggregateHexes([pts[0]], 13, 45.815).cells[0];
    assert.equal(single.q, big.q);
    assert.equal(single.r, big.r);
});

test('aggregateBalanceHexes computes residents/jobs mix and diverging color/alpha smoothly', () => {
    const res = [
        { lat: 45.8131, lng: 15.9772, value: 100 },
        { lat: 45.8300, lng: 16.0100, value: 200 },
    ];
    const jobs = [
        { lat: 45.81312, lng: 15.97722, value: 100 },
        { lat: 45.8450, lng: 16.0200, value: 300 },
    ];
    const out = density.aggregateBalanceHexes(res, jobs, 13, 45.815);
    assert.equal(out.cells.length, 3);
    const mixed = out.cells.find(c => c.resSum === 100 && c.jobSum === 100);
    assert.ok(mixed);
    assert.equal(mixed.jobShare, 0.5);
    assert.equal(density.balanceColorForShare(0), 'rgb(0, 149, 173)');
    assert.equal(density.balanceColorForShare(0.5), 'rgb(234, 179, 8)');
    assert.equal(density.balanceColorForShare(1), 'rgb(209, 22, 117)');
    assert.ok(density.balanceAlphaForDensity(20000) > density.balanceAlphaForDensity(800));
});

test('aggregateBubbles and aggregateDualBubbles scale area proportionally and merge dual pie bubbles', () => {
    const pts = [
        { lat: 45.8131, lng: 15.9772, value: 100 },
        { lat: 45.8132, lng: 15.9773, value: 400 },
    ];
    const street = density.aggregateBubbles(pts, 16, 45.815, 'residents');
    assert.equal(street.clusterM, 0);
    assert.equal(street.bubbles.length, 2);
    assert.equal(street.bubbles[0].sum, 400);
    const ratio = street.bubbles[0].radiusPx / street.bubbles[1].radiusPx;
    assert.ok(Math.abs(ratio - 2) < 0.01);

    const city = density.aggregateBubbles(pts, 13, 45.815, 'residents');
    assert.equal(city.clusterM, 260);
    assert.equal(city.bubbles.length, 1);
    assert.equal(city.bubbles[0].sum, 500);

    const dual = density.aggregateDualBubbles(
        [{ lat: 45.8131, lng: 15.9772, value: 300 }],
        [{ lat: 45.8131, lng: 15.9772, value: 100 }],
        16,
        45.815,
    );
    assert.equal(dual.bubbles.length, 1);
    assert.equal(dual.bubbles[0].resSum, 300);
    assert.equal(dual.bubbles[0].jobSum, 100);
    assert.equal(dual.bubbles[0].total, 400);
});

test('generateDensityDots produces deterministic interleaved dots scaled by zoom', () => {
    const res = [{ lat: 45.8131, lng: 15.9772, value: 100 }];
    const job = [{ lat: 45.8131, lng: 15.9772, value: 75 }];
    const a = density.generateDensityDots(res, job, 12, 45.815);
    const b = density.generateDensityDots(res, job, 12, 45.815);
    assert.equal(a.unit, 25);
    assert.equal(a.dots.length, 7);
    assert.deepEqual(a.dots, b.dots);
    const street = density.generateDensityDots(res, job, 16, 45.815);
    assert.equal(street.unit, 5);
    assert.equal(street.dots.length, 35);
});

test('prepareAreaFeatures and aggregateAreas bin points into polygons and compute area density', () => {
    const geojson = {
        type: 'FeatureCollection',
        features: [
            {
                type: 'Feature',
                properties: { name: 'Alpha District' },
                geometry: {
                    type: 'Polygon',
                    coordinates: [[[15.96, 45.80], [15.99, 45.80], [15.99, 45.82], [15.96, 45.82], [15.96, 45.80]]],
                },
            },
        ],
    };
    const prepared = density.prepareAreaFeatures(geojson);
    assert.equal(prepared.length, 1);
    assert.ok(prepared[0].areaKm2 > 4 && prepared[0].areaKm2 < 6);
    const agg = density.aggregateAreas(
        prepared,
        [{ lat: 45.81, lng: 15.975, value: 500 }, { lat: 45.90, lng: 16.20, value: 999 }],
        [{ lat: 45.81, lng: 15.975, value: 250 }],
    );
    assert.equal(agg[0].resSum, 500);
    assert.equal(agg[0].jobSum, 250);
    assert.equal(agg[0].total, 750);
    assert.ok(Math.abs(agg[0].jobShare - (1 / 3)) < 1e-6);
    assert.equal(agg[0].loaded, true);
    // Points loaded only for a part of the district: its total would be too low.
    const partly = density.aggregateAreas(prepared, [], [], ([, , east]) => east <= 15.98);
    assert.equal(partly[0].loaded, false);
});

test('computeDensityContours extracts smooth marching-squares isoline segments around dense peaks', () => {
    const pts = [];
    for (let i = 0; i < 40; i += 1) {
        pts.push({ lat: 45.81 + (i % 5) * 0.0005, lng: 15.975 + Math.floor(i / 5) * 0.0005, value: 150 });
    }
    const out = density.computeDensityContours(
        pts,
        { west: 15.95, east: 16.00, south: 45.79, north: 45.83 },
        13,
        'both',
    );
    assert.ok(out.cols > 0 && out.rows > 0);
    assert.equal(out.levels.length, 4);
    assert.ok(out.levels[0].segments.length > 0);
});

test('aggregateBuildingLabels merges residents and jobs on shared building centroids sorted largest first', () => {
    const labels = density.aggregateBuildingLabels(
        [{ lat: 45.813101, lng: 15.977201, value: 42 }, { lat: 45.814, lng: 15.978, value: 10 }],
        [{ lat: 45.813101, lng: 15.977201, value: 18 }, { lat: 45.815, lng: 15.979, value: 95 }],
    );
    assert.equal(labels.length, 3);
    assert.equal(labels[0].jobs, 95);
    assert.equal(labels[1].residents, 42);
    assert.equal(labels[1].jobs, 18);
    assert.equal(labels[1].total, 60);
});

test('densityClassIndex and formatCompactCount stay consistent', () => {
    assert.equal(density.densityClassIndex(100, 'residents'), 0);
    assert.equal(density.densityClassIndex(600, 'residents'), 1);
    assert.equal(density.densityClassIndex(25000, 'residents'), 6);
    assert.equal(density.formatCompactCount(42, 'en'), '42');
    assert.equal(density.formatCompactCount(1450, 'en'), '1.5k');
    assert.equal(density.formatCompactCount(12400, 'en'), '12k');
    assert.equal(density.formatCompactCount(0, 'en'), '');
});

test('applyCanvasZoomTransform locks painted ground point to exact layer pixel across zoom-out, zoom-in, and pan', () => {
    const pt = (x, y) => ({
        x,
        y,
        multiplyBy(k) { return pt(this.x * k, this.y * k); },
        add(o) { return pt(this.x + o.x, this.y + o.y); },
        subtract(o) { return pt(this.x - o.x, this.y - o.y); },
    });
    const size = pt(1000, 800);
    const panePos = pt(320, -140);
    const project = (latLng, zoom) => {
        const s = 256 * (2 ** zoom);
        return pt(latLng.lng * s, latLng.lat * s);
    };
    const fakeMap = {
        getSize: () => size,
        getZoomScale: (toZoom, fromZoom) => 2 ** (toZoom - fromZoom),
        project,
        _getNewPixelOrigin: (center, zoom) => {
            const p = project(center, zoom);
            return pt(Math.round(p.x - size.x / 2 + panePos.x), Math.round(p.y - size.y / 2 + panePos.y));
        },
    };
    let applied = null;
    const fakeL = {
        Browser: { any3d: true },
        DomUtil: {
            setTransform: (_el, offset, scale) => { applied = { offset, scale }; },
        },
    };

    const paintedCenter = { lat: 0.4, lng: 0.25 };
    const paintedZoom = 14;
    const padding = 0.25;
    for (const [nextZoom, nextCenter] of [
        [12.3, { lat: 0.402, lng: 0.255 }], // zoom out off-center
        [16.2, { lat: 0.399, lng: 0.248 }], // zoom in off-center
    ]) {
        density.applyCanvasZoomTransform(fakeL, fakeMap, {}, paintedCenter, paintedZoom, padding, nextCenter, nextZoom);
        const expectedLayerPt = project(paintedCenter, nextZoom).subtract(fakeMap._getNewPixelOrigin(nextCenter, nextZoom));
        const canvasCenterX = applied.offset.x + applied.scale * size.x * (0.5 + padding);
        const canvasCenterY = applied.offset.y + applied.scale * size.y * (0.5 + padding);
        assert.ok(Math.abs(canvasCenterX - expectedLayerPt.x) < 1e-6);
        assert.ok(Math.abs(canvasCenterY - expectedLayerPt.y) < 1e-6);
    }
});
