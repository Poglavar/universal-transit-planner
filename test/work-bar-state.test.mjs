// Unit tests for the unified top editing bar's state model (web/work-bar-state.js):
// which mode toggles and contextual actions appear while drawing, editing,
// placing stations, and editing electrification. Texts come from i18n.js in Croatian.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function load(file, globals = {}) {
    const module = { exports: {} };
    vm.runInNewContext(readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8'), {
        module, globalThis: {}, URL, URLSearchParams, ...globals,
    }, { filename: file });
    return module.exports;
}

const { t } = load('i18n.js', { window: { location: { search: '?lang=hr' } } });
const api = load('work-bar-state.js');
const plain = (value) => JSON.parse(JSON.stringify(value));
const workBarModel = (state) => plain(api.workBarModel(state, t));
const toolButtonsModel = (state) => plain(api.toolButtonsModel(state, t));
const { escapeIntent } = api;

const ids = (model) => model.actions.map(action => action.id);
const byId = (model, id) => model.actions.find(action => action.id === id);

test('every text the bar and mode buttons show has a translation', () => {
    const states = [
        { mode: 'drawLine' },
        { mode: 'drawLine', gauge: 'g1000', draftPoints: 2, centerTarget: true, snapJoins: true },
        { mode: 'drawLine', extending: true },
        { mode: 'edit' },
        { mode: 'edit', centerTarget: true, selectedNode: { removable: true, movable: true } },
        { mode: 'placeStation' },
        { mode: 'explore', electrification: { trackName: 'Trasa 1', choice: 'no', rangeStart: 0 } },
    ];
    const texts = states.flatMap((state) => {
        const model = workBarModel(state);
        return model.actions.flatMap(action => [action.label, action.title, action.ariaLabel]);
    });
    const tools = Object.values(toolButtonsModel({ canEdit: false }));
    texts.push(...tools.flatMap(tool => [tool.label, tool.title, tool.ariaLabel]));
    assert.deepEqual(texts.filter(text => /^[a-z]+[A-Z]\w*$/.test(text || '')), []);
});

test('contextual controls are hidden in browse mode and show gauge + undo without done when edit is unlocked', () => {
    const idle = workBarModel({ mode: 'explore' });
    assert.equal(idle.visible, false);
    assert.deepEqual(idle.actions, []);
    assert.equal(idle.title, undefined);
    assert.equal(idle.hint, undefined);

    const unlocked = workBarModel({ mode: 'explore', editUnlocked: true, gauge: 'g1435', canUndo: true });
    assert.equal(unlocked.visible, true);
    assert.deepEqual(ids(unlocked), ['gauge:g1000', 'gauge:g1435', 'undo']);
    assert.equal(byId(unlocked, 'done'), undefined);
});

test('drawing offers inline gauge toggle, undo, finish and cancel (no redo button); finish needs two points', () => {
    const empty = workBarModel({ mode: 'drawLine', gauge: 'g1435', draftPoints: 0 });
    assert.deepEqual(ids(empty), ['gauge:g1000', 'gauge:g1435', 'undo', 'finish', 'cancel']);
    assert.equal(byId(empty, 'gauge:g1000').pressed, false);
    assert.equal(byId(empty, 'gauge:g1435').pressed, true);
    assert.equal(byId(empty, 'gauge:g1000').enabled, true);
    assert.equal(byId(empty, 'finish').enabled, false);
    assert.equal(byId(empty, 'undo').enabled, false);
    assert.equal(byId(empty, 'redo'), undefined);

    const metre = workBarModel({ mode: 'drawLine', gauge: 'g1000', draftPoints: 1, canUndo: true });
    assert.equal(byId(metre, 'gauge:g1000').pressed, true);
    assert.equal(byId(metre, 'gauge:g1435').pressed, false);
    assert.equal(byId(metre, 'finish').enabled, false);
    assert.equal(byId(metre, 'undo').enabled, true);

    const two = workBarModel({ mode: 'drawLine', draftPoints: 2 });
    assert.equal(byId(two, 'finish').enabled, true);
});

test('extending an existing track locks the inline gauge toggle', () => {
    const extending = workBarModel({ mode: 'drawLine', gauge: 'g1000', extending: true, draftPoints: 1 });
    assert.equal(byId(extending, 'gauge:g1000').enabled, false);
    assert.equal(byId(extending, 'gauge:g1000').pressed, true);
    assert.equal(byId(extending, 'gauge:g1435').enabled, false);
    assert.match(byId(extending, 'gauge:g1435').title, /produžuje/);
});

test('touch screens get the centre target and an add-point button while drawing', () => {
    const touch = workBarModel({ mode: 'drawLine', draftPoints: 1, centerTarget: true });
    assert.equal(touch.showCenterTarget, true);
    assert.deepEqual(ids(touch), ['gauge:g1000', 'gauge:g1435', 'undo', 'add-point', 'finish', 'cancel']);
    assert.equal(byId(touch, 'add-point').variant, 'primary');

    const mouse = workBarModel({ mode: 'drawLine', draftPoints: 1, centerTarget: false });
    assert.equal(mouse.showCenterTarget, false);
    assert.ok(!ids(mouse).includes('add-point'));
});

test('editing offers heights and undo without a done button; a selected node adds its own actions', () => {
    const plain = workBarModel({ mode: 'edit', canUndo: true, heightsVisible: true });
    assert.deepEqual(ids(plain), ['heights', 'undo']);
    assert.equal(byId(plain, 'heights').pressed, true);
    assert.equal(workBarModel({ mode: 'edit', heightsVisible: false }).actions[0].pressed, false);
    assert.equal(plain.showCenterTarget, false);

    const node = workBarModel({ mode: 'edit', selectedNode: { removable: true, movable: true, reason: '' } });
    assert.deepEqual(ids(node), ['heights', 'undo', 'remove-node']);
    assert.equal(byId(node, 'remove-node').enabled, true);

    const junction = workBarModel({
        mode: 'edit',
        selectedNode: { removable: false, movable: false, reason: 'Čvor je spoj s drugom trasom.' },
    });
    assert.equal(byId(junction, 'remove-node').enabled, false);
    assert.equal(byId(junction, 'remove-node').title, 'Čvor je spoj s drugom trasom.');

    const touchNode = workBarModel({ mode: 'edit', centerTarget: true, selectedNode: { removable: true, movable: true, reason: '' } });
    assert.deepEqual(ids(touchNode), ['heights', 'undo', 'move-node', 'remove-node']);
    assert.equal(touchNode.showCenterTarget, true);
});

test('a junction cannot be moved to the centre target: no target and a disabled button with reason', () => {
    const junction = workBarModel({
        mode: 'edit',
        centerTarget: true,
        selectedNode: { removable: false, movable: false, reason: 'Čvor je spoj s drugom trasom.' },
    });
    assert.equal(byId(junction, 'move-node').enabled, false);
    assert.equal(byId(junction, 'move-node').title, 'Čvor je spoj s drugom trasom.');
    assert.equal(junction.showCenterTarget, false);

    const endpoint = workBarModel({
        mode: 'edit',
        centerTarget: true,
        selectedNode: { removable: false, movable: true, reason: 'Krajnji čvor trase ne može se ukloniti.' },
    });
    assert.equal(byId(endpoint, 'move-node').enabled, true);
    assert.equal(endpoint.showCenterTarget, true);
});

test('with the centre target on a route the add button says it joins and finishes', () => {
    const joins = workBarModel({ mode: 'drawLine', draftPoints: 1, centerTarget: true, snapJoins: true });
    assert.equal(byId(joins, 'add-point').label, '✓ Spoji i završi');
    const first = workBarModel({ mode: 'drawLine', draftPoints: 0, centerTarget: true, snapJoins: true });
    assert.equal(byId(first, 'add-point').label, '＋ Dodaj točku');
    const free = workBarModel({ mode: 'drawLine', draftPoints: 2, centerTarget: true, snapJoins: false });
    assert.equal(byId(free, 'add-point').label, '＋ Dodaj točku');
});

test('undo names the step it would take, only when it can take it', () => {
    const model = workBarModel({
        mode: 'edit', canUndo: true, undoLabel: 'dodavanje čvora',
    });
    assert.equal(byId(model, 'undo').ariaLabel, 'Poništi: dodavanje čvora');
    assert.equal(byId(model, 'undo').title, 'Poništi: dodavanje čvora (Ctrl/Cmd+Z)');
    const disabled = workBarModel({ mode: 'edit', canUndo: false, undoLabel: 'dodavanje čvora' });
    assert.equal(byId(disabled, 'undo').ariaLabel, 'Poništi');
});

test('station placement has no done button (toggle button / Esc / pencil exit)', () => {
    const model = workBarModel({ mode: 'placeStation' });
    assert.equal(model.visible, false);
    assert.deepEqual(ids(model), []);
});

test('electrification shows its three states and done', () => {
    const model = workBarModel({ mode: 'explore', electrification: { trackName: 'Trasa 2', choice: 'contact_line', rangeStart: null } });
    assert.equal(model.visible, true);
    assert.deepEqual(ids(model), ['electrification:contact_line', 'electrification:no', 'electrification:unknown', 'done']);
    assert.deepEqual(model.actions.slice(0, 3).map(action => action.pressed), [true, false, false]);
});

test('Esc while drawing pauses first, asks second, and leaves only an empty drawing', () => {
    assert.equal(escapeIntent({ mode: 'drawLine', draftPoints: 0 }), 'leave');
    assert.equal(escapeIntent({ mode: 'drawLine', draftPoints: 2, penLifted: false }), 'lift-pen');
    assert.equal(escapeIntent({ mode: 'drawLine', draftPoints: 2, penLifted: true }), 'ask');
    assert.equal(escapeIntent({ mode: 'edit', draftPoints: 2 }), 'none');
});

test('the planner loads the work bar model before its view, and both before transit.js, without a bottom workBar', () => {
    const html = readFileSync(new URL('../web/transit.html', import.meta.url), 'utf8');
    const at = (name) => html.indexOf(`src="${name}`);
    assert.ok(at('work-bar-state.js') > 0);
    assert.ok(at('work-bar-state.js') < at('work-bar.js'));
    assert.ok(at('work-bar.js') < at('transit.js'));
    assert.ok(at('route-edit-midpoints.js') > 0 && at('route-edit-midpoints.js') < at('route-edit.js'));
    assert.equal(html.includes('id="workBar"'), false);
    assert.equal(html.includes('id="mapGaugePicker"'), false);
    assert.equal(html.includes('id="toggleRouteEditing"'), false);
    assert.equal(html.includes('id="toggleElectrificationEditing"'), false);
});

test('mode buttons keep their labels while active and never become finish buttons', () => {
    const states = [
        { mode: 'drawLine', hasTracks: true },
        { mode: 'placeStation', hasTracks: true },
        { mode: 'edit', hasTracks: true },
    ];
    for (const state of states) {
        const model = toolButtonsModel({ canEdit: true, ...state });
        const labels = Object.values(model).map(tool => tool.label).filter(Boolean);
        assert.deepEqual(labels.filter(label => /Završi|Gotovo|Odustani/.test(label)), [], state.mode);
    }
    const drawing = toolButtonsModel({ canEdit: true, mode: 'drawLine', hasTracks: true });
    assert.deepEqual([drawing.track.label, drawing.track.active], ['＋ Trasa', true]);
    assert.equal(drawing.station.enabled, true);
    assert.deepEqual(Object.keys(drawing), ['track', 'station']);
});

test('mode buttons: station placement needs a route', () => {
    const empty = toolButtonsModel({ canEdit: true, mode: 'explore', hasTracks: false });
    assert.equal(empty.track.enabled, true);
    assert.equal(empty.station.enabled, false);
    assert.equal(empty.station.title, 'Nacrtajte prvo trasu.');
    const network = toolButtonsModel({ canEdit: true, mode: 'explore', hasTracks: true });
    assert.equal(network.station.enabled, true);
    const placing = toolButtonsModel({ canEdit: true, mode: 'placeStation', hasTracks: false });
    assert.deepEqual([placing.station.active, placing.station.enabled], [true, true]);
});

test('mode buttons: a project that cannot be edited disables them all', () => {
    const model = toolButtonsModel({ canEdit: false, mode: 'explore', hasTracks: true });
    for (const name of ['track', 'station']) {
        assert.equal(model[name].enabled, false, name);
    }
});
