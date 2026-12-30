import assert from 'node:assert/strict';
import test from 'node:test';
import '../web/station3d-deeplink.js';

const { leaveStation3DDeepLink } = globalThis.__station3dDeepLink;

function tab(entries) {
    const did = []; const timers = new Map(); let pagehide = null; let next = 1;
    return {
        did,
        history: { length: entries, back: () => did.push('back') },
        close: () => did.push('close'),
        setTimeout: (run) => { timers.set(next, run); return next++; },
        clearTimeout: id => timers.delete(id),
        addEventListener: (type, run) => { if (type === 'pagehide') pagehide = run; },
        leave: () => pagehide(),
        wait: () => { for (const run of timers.values()) run(); },
    };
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
