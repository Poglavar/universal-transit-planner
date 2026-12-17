// Unit tests for the planner's one undo/redo history (web/route-edit-history.js), shared by
// drawing, map edits and height edits, and for its keyboard shortcuts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function load(file) {
    const module = { exports: {} };
    vm.runInNewContext(readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8'), { module, globalThis: {} }, { filename: file });
    return module.exports;
}

const {
    createHistory,
    isEditableTarget,
    isRedoShortcut,
    isUndoShortcut,
} = load('route-edit-history.js');

test('network edits undo in reverse commit order', () => {
    const history = createHistory(50);
    const undone = [];
    history.push({ label: 'first', undo: () => undone.push('first') });
    history.push({ label: 'second', undo: () => undone.push('second') });

    assert.equal(history.size, 2);
    assert.equal(history.undo().label, 'second');
    assert.equal(history.undo().label, 'first');
    assert.deepEqual(undone, ['second', 'first']);
    assert.equal(history.undo(), null);
});

test('history is bounded and clear establishes a new editor session', () => {
    const history = createHistory(2);
    const undone = [];
    for (const label of ['one', 'two', 'three']) {
        history.push({ label, undo: () => undone.push(label) });
    }

    assert.equal(history.size, 2);
    history.undo();
    history.undo();
    assert.deepEqual(undone, ['three', 'two']);

    history.push({ label: 'new', undo() {} });
    history.clear();
    assert.equal(history.size, 0);
    assert.equal(history.peek(), null);
});

test('a failed restoration remains available instead of losing the undo entry', () => {
    const history = createHistory();
    const failure = new Error('restore failed');
    history.push({ label: 'move', undo: () => { throw failure; } });

    assert.throws(() => history.undo(), failure);
    assert.equal(history.size, 1);
    assert.equal(history.peek().label, 'move');
});

test('an undone entry with a redo function can be redone, and a new edit ends that branch', () => {
    const history = createHistory(50);
    const log = [];
    const entry = (label) => ({ label, undo: () => log.push(`undo ${label}`), redo: () => log.push(`redo ${label}`) });
    history.push(entry('a'));
    history.push(entry('b'));

    history.undo();
    history.undo();
    assert.equal(history.redoSize, 2);
    assert.equal(history.peekRedo().label, 'a', 'peekRedo names the step the next redo takes');
    assert.equal(history.redo().label, 'a');
    assert.equal(history.peekRedo().label, 'b');
    assert.equal(history.size, 1);
    assert.deepEqual(log, ['undo b', 'undo a', 'redo a']);

    history.push(entry('c'));
    assert.equal(history.redoSize, 0, 'a new edit drops what could still be redone');
    assert.equal(history.redo(), null);
    assert.equal(history.peekRedo(), null);
});

test('an entry without redo is undo-only, and clear empties both directions', () => {
    const history = createHistory(50);
    history.push({ label: 'once', undo() {} });
    history.undo();
    assert.equal(history.redoSize, 0);

    history.push({ label: 'twice', undo() {}, redo() {} });
    history.undo();
    assert.equal(history.redoSize, 1);
    history.clear();
    assert.equal(history.redoSize, 0);
});

test('a failed redo stays available', () => {
    const history = createHistory();
    const failure = new Error('redo failed');
    history.push({ label: 'move', undo() {}, redo: () => { throw failure; } });
    history.undo();
    assert.throws(() => history.redo(), failure);
    assert.equal(history.redoSize, 1);
    assert.equal(history.size, 0);
});

test('redo is Ctrl/Cmd+Shift+Z or Ctrl+Y, never plain undo', () => {
    assert.equal(isRedoShortcut({ key: 'Z', ctrlKey: true, shiftKey: true }), true);
    assert.equal(isRedoShortcut({ key: 'z', metaKey: true, shiftKey: true }), true);
    assert.equal(isRedoShortcut({ key: 'y', ctrlKey: true }), true);
    assert.equal(isRedoShortcut({ key: 'z', ctrlKey: true }), false);
    assert.equal(isRedoShortcut({ key: 'y', metaKey: true }), false);
    assert.equal(isRedoShortcut({ key: 'z', ctrlKey: true, shiftKey: true, altKey: true }), false);
});

test('Ctrl-Z and Cmd-Z are undo, while modified redo chords are not', () => {
    assert.equal(isUndoShortcut({ key: 'z', ctrlKey: true }), true);
    assert.equal(isUndoShortcut({ key: 'Z', metaKey: true }), true);
    assert.equal(isUndoShortcut({ key: 'z', ctrlKey: true, shiftKey: true }), false);
    assert.equal(isUndoShortcut({ key: 'z', ctrlKey: true, altKey: true }), false);
    assert.equal(isUndoShortcut({ key: 'x', ctrlKey: true }), false);
});

test('typing controls retain the browser native undo behavior', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
        assert.equal(isEditableTarget({ tagName }), true);
    }
    assert.equal(isEditableTarget({ tagName: 'DIV', isContentEditable: true }), true);
    assert.equal(isEditableTarget({ tagName: 'DIV', isContentEditable: false }), false);
});

test('the history helper loads before the classic route editor', () => {
    const html = readFileSync(new URL('../web/transit.html', import.meta.url), 'utf8');
    assert.ok(html.indexOf('src="route-edit-history.js') >= 0);
    assert.ok(html.indexOf('src="route-edit-history.js') < html.indexOf('src="route-edit.js'));
});
