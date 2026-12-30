import assert from 'node:assert/strict';
import test from 'node:test';
import '../web/station3d-deeplink.js';

const { leaveStation3DDeepLink, station3DExit } = globalThis.__station3dDeepLink;

function tab(entries, { search = '', referrer = '', framed = false } = {}) {
    const did = []; const timers = new Map(); let pagehide = null; let next = 1;
    const win = {
        did,
        document: { referrer },
        location: { origin: 'https://city.example', pathname: '/planner/', search },
        history: { length: entries, back: () => did.push('back') },
        close: () => did.push('close'),
        setTimeout: (run) => { timers.set(next, run); return next++; },
        clearTimeout: id => timers.delete(id),
        addEventListener: (type, run) => { if (type === 'pagehide') pagehide = run; },
        leave: () => pagehide(),
        wait: () => { for (const run of timers.values()) run(); },
    };
    win.self = win; win.top = framed ? {} : win;
    return win;
}

test('Natrag goes to the page before the link, and the planner map stays out of sight', () => {
    const win = tab(3);
    leaveStation3DDeepLink(win, () => win.did.push('map'));
    win.leave(); win.wait();
    assert.deepEqual(win.did, ['back']);
});

test('Natrag closes a tab the link was opened in', () => {
    const win = tab(1);
    leaveStation3DDeepLink(win, () => win.did.push('map'));
    win.leave(); win.wait();
    assert.deepEqual(win.did, ['close']);
});

test('a browser that will not close the tab leaves the reader on the planner map, not on a stopped loading screen', () => {
    const win = tab(1);
    leaveStation3DDeepLink(win, () => win.did.push('map'));
    win.wait();
    assert.deepEqual(win.did, ['close', 'map']);
});

const exits = (win, times = 1) => {
    const exit = station3DExit(win, () => win.did.push('map'));
    for (let i = 0; i < times; i += 1) exit();
    return win.did;
};
const walk = '?st3d=walk&lat=45.8&lon=15.9';

test('closing a walk another page opened leaves with it', () => {
    assert.deepEqual(exits(tab(2, { search: walk, referrer: 'https://city.example/projects/7' })), ['back'], 'another page of the same site');
    assert.deepEqual(exits(tab(2, { search: walk, referrer: 'https://other.example/' })), ['back']);
    assert.deepEqual(exits(tab(1, { search: walk })), ['close'], 'a tab opened without a referrer');
});

test('every other exit closes onto the planner map', () => {
    assert.deepEqual(exits(tab(2, { search: walk })), ['map'], 'a pasted link');
    assert.deepEqual(exits(tab(2, { search: walk, referrer: 'https://city.example/planner/' })), ['map'], 'the planner itself');
    assert.deepEqual(exits(tab(1)), ['map'], 'a session opened on the map');
    assert.deepEqual(exits(tab(3, { search: walk, referrer: 'https://other.example/', framed: true })), ['map'], 'a framed walk');
    assert.deepEqual(exits(tab(2, { search: walk, referrer: 'https://other.example/' }), 2), ['back', 'map'], 'a second exit');
});
