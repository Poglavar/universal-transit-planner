import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../web/density-layer.js', import.meta.url), 'utf8');
const mod = { exports: {} };
const sandbox = { module: mod, exports: mod.exports, globalThis: {} };
vm.runInNewContext(source, sandbox);
const density = mod.exports;

test('normalizeDensityMode accepts heatmap, bubbles, and hexes and defaults unknown values to heatmap', () => {
    assert.equal(density.normalizeDensityMode('heatmap'), 'heatmap');
    assert.equal(density.normalizeDensityMode('BUBBLES'), 'bubbles');
    assert.equal(density.normalizeDensityMode(' hexes '), 'hexes');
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

    // Same coordinates must land in the exact same (q, r) cell regardless of other points.
    const single = density.aggregateHexes([pts[0]], 13, 45.815).cells[0];
    assert.equal(single.q, big.q);
    assert.equal(single.r, big.r);
});

test('aggregateBubbles renders per-building proportional circles at street zoom and clusters at city zoom', () => {
    const pts = [
        { lat: 45.8131, lng: 15.9772, value: 100 },
        { lat: 45.8132, lng: 15.9773, value: 400 },
    ];
    const street = density.aggregateBubbles(pts, 16, 45.815, 'residents');
    assert.equal(street.clusterM, 0);
    assert.equal(street.bubbles.length, 2);
    // Larger bubble sorts first so smaller bubbles draw on top.
    assert.equal(street.bubbles[0].sum, 400);
    assert.equal(street.bubbles[1].sum, 100);
    // 4x value => 2x radius (proportional area), within clamp bounds.
    const ratio = street.bubbles[0].radiusPx / street.bubbles[1].radiusPx;
    assert.ok(Math.abs(ratio - 2) < 0.01);

    // At z=13 (260 m cluster), the two points (~14 m apart) merge into one value-weighted centroid bubble.
    const city = density.aggregateBubbles(pts, 13, 45.815, 'residents');
    assert.equal(city.clusterM, 260);
    assert.equal(city.bubbles.length, 1);
    assert.equal(city.bubbles[0].sum, 500);
    assert.equal(city.bubbles[0].count, 2);
    assert.ok(city.bubbles[0].lat > 45.81316 && city.bubbles[0].lat < 45.8132);
});

test('densityClassIndex maps densities across the 7 perceptual ramp bands', () => {
    assert.equal(density.densityClassIndex(100, 'residents'), 0);
    assert.equal(density.densityClassIndex(600, 'residents'), 1);
    assert.equal(density.densityClassIndex(25000, 'residents'), 6);
    assert.equal(density.densityClassIndex(500, 'jobs'), 1);
    assert.equal(density.densityClassIndex(30000, 'jobs'), 6);
});

test('formatCompactCount formats small and thousands counts cleanly', () => {
    assert.equal(density.formatCompactCount(42, 'en'), '42');
    assert.equal(density.formatCompactCount(1450, 'en'), '1.5k');
    assert.equal(density.formatCompactCount(12400, 'en'), '12k');
    assert.equal(density.formatCompactCount(0, 'en'), '');
});
