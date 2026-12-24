// One place looked at in the flat map and in a 3D viewer (web/map-camera.js).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const module = { exports: {} };
vm.runInNewContext(await readFile(new URL('../web/map-camera.js', import.meta.url), 'utf8'), { module });
const camera = module.exports;
const close = (actual, expected, within) => assert.ok(Math.abs(actual - expected) < within, `${actual} is not ${expected}`);

const ZAGREB = { lat: 45.8, lon: 15.97, zoom: 15 };

test('with nothing covered both look at the same point, at the ground each pixel covers', () => {
    const view = camera.toViewer(ZAGREB, {});
    close(view.lat, 45.8, 1e-9);
    close(view.lon, 15.97, 1e-9);
    close(view.metresPerPixel, 3.33, 0.005);
});

test('the viewer looks at what stands in the middle of the uncovered part of the map', () => {
    // 352 px of menu at the right: 176 px further left is the middle, some 586 m at this zoom.
    const view = camera.toViewer(ZAGREB, { right: 352, bottom: 200 });
    close((view.lon - 15.97) * 111320 * Math.cos(45.8 * Math.PI / 180), -176 * view.metresPerPixel, 2);
    // 200 px of profile at the bottom: the middle is 100 px further up, to the north.
    close((view.lat - 45.8) * 111320, 100 * view.metresPerPixel, 2);
});

test('there and back is the same view, whatever is covered', () => {
    for (const insets of [{}, { right: 352 }, { left: 40, top: 50, right: 352, bottom: 240 }]) {
        const back = camera.toMap(camera.toViewer(ZAGREB, insets), insets);
        close(back.lat, ZAGREB.lat, 1e-6);
        close(back.lon, ZAGREB.lon, 1e-9);
        close(back.zoom, ZAGREB.zoom, 1e-4);
    }
});
