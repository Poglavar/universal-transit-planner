import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../web/planner-leaderboard.js', import.meta.url), 'utf8');

function fixture() {
    const listeners = new Map();
    const frames = [];
    const selected = [];
    const location = new URL('https://example.test/planner/?project=12');
    const window = { addEventListener(name, callback) { listeners.set(name, callback); } };
    const dialog = {
        ...window, open: false, showModal() { this.open = true; }, close() { this.open = false; },
        append(frame) { frames.push(frame); },
    };
    const action = { ...window, setAttribute() {} };
    const document = {
        getElementById: id => id === 'leaderboardDialog' ? dialog : action,
        createElement: () => ({}),
    };
    const history = {
        state: { initial: true }, backs: 0,
        pushState(state) { this.state = state; }, back() { this.backs++; },
    };
    const pop = state => { history.state = state; listeners.get('popstate')({ state }); };
    vm.runInNewContext(source, { window, document, history, location, URL });
    const board = window.__plannerLeaderboard.create({
        link: { href: 'leaderboard.html', getAttribute() { return this.href; } },
        ui: en => en, currentId: () => '12', language: 'hr', select: id => selected.push(id),
    });
    return { board, frames, dialog, selected, history, pop, action };
}

test('the first open mounts one frame and one history entry, Back and Forward retain it', () => {
    const { board, frames, dialog, history, pop, action } = fixture();
    assert.equal(frames.length, 0);
    board.open();
    board.open();
    assert.equal(frames.length, 1);
    assert.ok(dialog.open);
    assert.match(frames[0].src, /leaderboard.html\?lang=hr&from=12/);
    const entry = history.state;
    assert.ok(entry.plannerLeaderboard);
    assert.ok(entry.initial);
    frames[0].leaderboardHost.setTab('unranked');
    assert.match(action.href, /tab=unranked/);
    pop(null);
    assert.equal(dialog.open, false);
    assert.equal(history.backs, 0);
    pop(entry);
    assert.ok(dialog.open);
    assert.equal(frames.length, 1);
});

test('same-project selection closes, different project waits for the map history entry', () => {
    const { board, frames, history, pop, selected } = fixture();
    board.open();
    const host = frames[0].leaderboardHost;
    host.dismiss(12);
    pop(null);
    assert.deepEqual(selected, []);
    board.open();
    host.dismiss(21);
    host.dismiss(22);
    assert.equal(history.backs, 2);
    assert.deepEqual(selected, []);
    pop(null);
    assert.deepEqual(selected, [21]);
});
