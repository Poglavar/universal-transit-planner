import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import '../web/station-parcels.js';

const { createInspector, markup } = globalThis.__stationParcels;

test('skip fleeting selections, ignore stale reads, reuse the selected walking polygon', async () => {
    const calls = [];
    let updates = 0;
    const inspector = createInspector({
        delay: 0,
        request: (polygon, signal) => new Promise(resolve => calls.push({ polygon, signal, resolve })),
        update: () => updates++,
    });
    const first = {}, next = {};
    inspector.select({});
    inspector.select(null);
    inspector.select(first);
    inspector.select(first);
    await wait(5);
    assert.equal(calls.length, 1);
    inspector.select(next);
    assert.ok(calls[0].signal.aborted);
    calls[0].resolve({ covered: 2 });
    await wait(5);
    assert.equal(updates, 0);
    calls[1].resolve({ covered: 3 });
    await wait(5);
    assert.equal(inspector.read(next).covered, 3);
    inspector.select(null);
    inspector.select(next);
    await wait(5);
    assert.equal(updates, 1);
    assert.equal(calls.length, 2);
});

test('failed loads stay unavailable until reselected, then can recover', async () => {
    let calls = 0;
    const inspector = createInspector({
        delay: 0, update() {},
        request: async () => {
            if (++calls === 1) throw new Error('offline');
            return { covered: 1 };
        },
    });
    const polygon = {};
    inspector.select(polygon);
    await wait(5);
    assert.equal(inspector.read(polygon), null);
    inspector.select(null);
    inspector.select(polygon);
    await wait(5);
    assert.equal(inspector.read(polygon).covered, 1);
});

test('missing owners do not fabricate zeroes, parcel area is still available', () => {
    const data = { covered: 0, distinctOwners: null, all: { count: 4, areaM2: 123 } };
    const html = markup(data, 'area', (en, hr) => hr, String);
    assert.match(html, /123 m²/);
    assert.match(html, /Suvlasnika<.*?>—</);
    assert.match(html, /Jedan vlasnik<.*?>—</);
    assert.match(markup(null, 'count', en => en, String), /unavailable/);
});

test('loading parcel markup renders every label immediately with an inline spinner per figure and no greyed overlay', () => {
    const html = markup(undefined, 'count', (en, hr) => hr, String);
    assert.doesNotMatch(html, /sel-parcel-loading-overlay/);
    assert.doesNotMatch(html, /…|\.\.\./);
    assert.match(html, /Suvlasnika/);
    assert.match(html, /Ukupno parcela/);
    assert.match(html, /Javno vlasništvo/);
    assert.equal((html.match(/ui-spinner--sm/g) || []).length, 8);
});
