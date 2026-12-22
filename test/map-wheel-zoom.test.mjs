import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../web/map-wheel-zoom.js', import.meta.url), 'utf8');
const mod = { exports: {} };
const sandbox = { module: mod, exports: mod.exports, window: {} };
vm.runInNewContext(source, sandbox);
const { createModel, RATES } = mod.exports;

function play(model, events, { zoom = 14, until = 1000, min = 2, max = 19 } = {}) {
    const frames = [];
    const queue = [...events];
    for (let now = 0; now <= until; now += 16) {
        while (queue.length && queue[0].at <= now) {
            const { at, ...event } = queue.shift();
            model.input({ deltaMode: 0, ctrlKey: false, shiftKey: false, ...event }, at);
        }
        const step = model.frame(now, zoom, min, max);
        if (step.zoom !== null) zoom = step.zoom;
        frames.push({ now, zoom, done: step.done });
        if (step.done && !queue.length && now > 0) break;
    }
    return frames;
}

const last = frames => frames[frames.length - 1];

test('trackpad nudge moves smoothly on the next frame by a small exact amount', () => {
    const frames = play(createModel(), [{ at: 0, deltaY: -2 }]);
    assert.ok(Math.abs(frames[0].zoom - (14 + 2 * RATES.trackpad)) < 1e-9);
    assert.ok(last(frames).zoom - 14 < 0.02);
});

test('two-finger scroll zooms continuously frame by frame and fires done once after idle', () => {
    const swipe = Array.from({ length: 24 }, (_, i) => ({ at: i * 10, deltaY: 3 }));
    const frames = play(createModel(), swipe);
    const during = frames.filter(f => f.now > 0 && f.now < 230).map(f => f.zoom);
    for (let i = 1; i < during.length; i += 1) {
        assert.ok(during[i] < during[i - 1]);
    }
    assert.equal(frames.filter(f => f.done).length, 1);
    assert.ok(Math.abs(last(frames).zoom - (14 - 72 * RATES.trackpad)) < 1e-9);
});

test('pinch doubling fingers apart zooms in by one exact level', () => {
    const step = (-100 * Math.LN2) / 10;
    const pinch = Array.from({ length: 10 }, (_, i) => ({ at: i * 10, deltaY: step, ctrlKey: true }));
    assert.ok(Math.abs(last(play(createModel(), pinch)).zoom - 15) < 1e-9);
});

test('mouse wheel notch eases smoothly and clamps runaway deltas', () => {
    const frames = play(createModel(), [{ at: 0, deltaY: -100 }]);
    assert.equal(frames.find(f => f.now === 16).zoom, 14);
    const middle = frames.find(f => f.now === 112).zoom;
    assert.ok(middle > 14.1 && middle < 14.5);
    assert.ok(Math.abs(last(frames).zoom - 14.5) < 1e-9);
    assert.ok(Math.abs(last(play(createModel(), [{ at: 0, deltaY: -5000 }])).zoom - 16) < 1e-9);
});

test('reduced motion (easeMs: 0) jumps immediately without easing', () => {
    const frames = play(createModel({ easeMs: 0 }), [{ at: 0, deltaY: -100 }]);
    assert.ok(Math.abs(frames.find(f => f.now === 48).zoom - 14.5) < 1e-9);
});
