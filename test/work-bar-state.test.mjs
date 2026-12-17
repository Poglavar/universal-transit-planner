// Unit tests for the planner work bar's state model (web/work-bar-state.js): which controls and
// guidance it shows while drawing, editing, placing stations and editing electrification, and
// which 📝 tool buttons can be used. Texts come from the page's own translator, in Croatian.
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
// Objects made in the sandbox have its prototypes; a JSON round-trip makes them comparable here.
const plain = (value) => JSON.parse(JSON.stringify(value));
const workBarModel = (state) => plain(api.workBarModel(state, t));
const toolButtonsModel = (state) => plain(api.toolButtonsModel(state, t));
const { escapeIntent } = api;

const ids = (model) => model.actions.map(action => action.id);
const byId = (model, id) => model.actions.find(action => action.id === id);

test('every text the bar and the tools show has a translation', () => {
    const states = [
        { mode: 'drawLine' }, { mode: 'drawLine', draftPoints: 2, centerTarget: true, snapJoins: true },
        { mode: 'drawLine', penLifted: true, extending: true }, { mode: 'edit', focusedTrack: true, problemCount: 1, hiddenNodes: 2 },
        { mode: 'edit', centerTarget: true, selectedNode: { removable: true, movable: true } }, { mode: 'placeStation' },
        { mode: 'edit', electrification: { trackName: 'Trasa 1', choice: 'no', rangeStart: 0 } },
    ];
    const texts = states.flatMap((state) => {
        const model = workBarModel(state);
        return [model.title, model.hint, ...model.actions.flatMap(action => [action.label, action.title, action.ariaLabel])];
    });
    const tools = Object.values(toolButtonsModel({ canEdit: false }));
    texts.push(...tools.flatMap(tool => [tool.label, tool.title, tool.ariaLabel]));
    // An untranslated key comes back as the key itself: camelCase with no spaces.
    assert.deepEqual(texts.filter(text => /^[a-z]+[A-Z]\w*$/.test(text || '')), []);
});

test('the bar is hidden outside drawing, editing and station placement', () => {
    assert.equal(workBarModel({ mode: 'explore' }).visible, false);
    assert.deepEqual(workBarModel({ mode: 'explore' }).actions, []);
});

test('drawing offers undo, redo, finish and cancel; finish needs two points', () => {
    const empty = workBarModel({ mode: 'drawLine', draftPoints: 0 });
    assert.deepEqual(ids(empty), ['undo', 'redo', 'finish', 'cancel']);
    assert.equal(byId(empty, 'finish').enabled, false);
    assert.equal(byId(empty, 'undo').enabled, false);

    const one = workBarModel({ mode: 'drawLine', draftPoints: 1, canUndo: true });
    assert.equal(byId(one, 'finish').enabled, false);
    assert.equal(byId(one, 'undo').enabled, true);

    const two = workBarModel({ mode: 'drawLine', draftPoints: 2, canRedo: true });
    assert.equal(byId(two, 'finish').enabled, true);
    assert.equal(byId(two, 'redo').enabled, true);
    assert.equal(two.showFigures, true);
    assert.equal(one.showFigures, false);
});

test('an extension is titled as one, and a paused drawing says how to go on', () => {
    assert.equal(workBarModel({ mode: 'drawLine', extending: true }).title, 'Nastavak trase');
    assert.match(workBarModel({ mode: 'drawLine', draftPoints: 3, penLifted: true }).hint, /zastalo/);
});

test('touch screens get the centre target and an add-point button while drawing', () => {
    const touch = workBarModel({ mode: 'drawLine', draftPoints: 1, centerTarget: true });
    assert.equal(touch.showCenterTarget, true);
    assert.deepEqual(ids(touch), ['undo', 'redo', 'add-point', 'finish', 'cancel']);
    assert.equal(byId(touch, 'add-point').variant, 'primary');

    const mouse = workBarModel({ mode: 'drawLine', draftPoints: 1, centerTarget: false });
    assert.equal(mouse.showCenterTarget, false);
    assert.ok(!ids(mouse).includes('add-point'));
});

test('editing offers the heights switch, undo, redo and done; a selected node adds its own actions', () => {
    const plain = workBarModel({ mode: 'edit', canUndo: true, heightsVisible: true });
    assert.deepEqual(ids(plain), ['heights', 'undo', 'redo', 'done']);
    assert.equal(byId(plain, 'heights').pressed, true);
    assert.equal(workBarModel({ mode: 'edit', heightsVisible: false }).actions[0].pressed, false);
    assert.equal(plain.showCenterTarget, false);

    const node = workBarModel({ mode: 'edit', selectedNode: { removable: true, movable: true, reason: '' } });
    assert.deepEqual(ids(node), ['heights', 'undo', 'redo', 'remove-node', 'done']);
    assert.equal(byId(node, 'remove-node').enabled, true);

    const junction = workBarModel({
        mode: 'edit',
        selectedNode: { removable: false, movable: false, reason: 'Čvor je spoj s drugom trasom.' },
    });
    assert.equal(byId(junction, 'remove-node').enabled, false);
    assert.equal(junction.hint, 'Čvor je spoj s drugom trasom.');

    const touchNode = workBarModel({ mode: 'edit', centerTarget: true, selectedNode: { removable: true, movable: true, reason: '' } });
    assert.deepEqual(ids(touchNode), ['heights', 'undo', 'redo', 'move-node', 'remove-node', 'done']);
    assert.equal(touchNode.showCenterTarget, true);
});

test('a junction cannot be moved to the centre target: no target, a disabled button, no promise in the hint', () => {
    const junction = workBarModel({
        mode: 'edit',
        centerTarget: true,
        selectedNode: { removable: false, movable: false, reason: 'Čvor je spoj s drugom trasom.' },
    });
    assert.equal(byId(junction, 'move-node').enabled, false);
    assert.equal(byId(junction, 'move-node').title, 'Čvor je spoj s drugom trasom.');
    assert.equal(junction.showCenterTarget, false);
    assert.equal(junction.hint, 'Čvor je spoj s drugom trasom.');

    const endpoint = workBarModel({
        mode: 'edit',
        centerTarget: true,
        selectedNode: { removable: false, movable: true, reason: 'Krajnji čvor trase ne može se ukloniti.' },
    });
    assert.equal(byId(endpoint, 'move-node').enabled, true);
    assert.equal(endpoint.showCenterTarget, true);
    assert.match(endpoint.hint, /pomaknuti na križić/);
});

test('with the centre target on a route the add button says it joins and finishes', () => {
    const joins = workBarModel({ mode: 'drawLine', draftPoints: 1, centerTarget: true, snapJoins: true });
    assert.equal(byId(joins, 'add-point').label, '✓ Spoji i završi');
    // The first point only starts the route there, it finishes nothing.
    const first = workBarModel({ mode: 'drawLine', draftPoints: 0, centerTarget: true, snapJoins: true });
    assert.equal(byId(first, 'add-point').label, '＋ Dodaj točku');
    const free = workBarModel({ mode: 'drawLine', draftPoints: 2, centerTarget: true, snapJoins: false });
    assert.equal(byId(free, 'add-point').label, '＋ Dodaj točku');
});

test('undo and redo name the step they would take, only when they can take it', () => {
    const model = workBarModel({
        mode: 'edit', canUndo: true, canRedo: false, undoLabel: 'dodavanje čvora', redoLabel: 'nova trasa',
    });
    assert.equal(byId(model, 'undo').ariaLabel, 'Poništi: dodavanje čvora');
    assert.equal(byId(model, 'undo').title, 'Poništi: dodavanje čvora (Ctrl/Cmd+Z)');
    assert.equal(byId(model, 'redo').ariaLabel, 'Ponovi');
});

test('the edit title names the route being worked on', () => {
    assert.equal(workBarModel({ mode: 'edit', focusedTrackName: 'Trasa 4' }).title, 'Uređivanje · Trasa 4');
    assert.equal(workBarModel({ mode: 'edit' }).title, 'Uređivanje mreže');
    assert.equal(workBarModel({
        mode: 'edit', focusedTrackName: 'Trasa 4', selectedNode: { removable: true, movable: true, reason: '' },
    }).title, 'Odabrani čvor');
});

test('the edit hint carries the thinned-node count and the problem count', () => {
    const model = workBarModel({ mode: 'edit', hiddenNodes: 7, problemCount: 2, focusedTrack: true });
    assert.match(model.hint, /Skriveno čvorova: 7/);
    assert.match(model.hint, /problema: 2/);
    assert.match(model.hint, /＋ između čvorova/);
    assert.doesNotMatch(workBarModel({ mode: 'edit' }).hint, /Skriveno/);
});

test('station placement has one way out', () => {
    assert.deepEqual(ids(workBarModel({ mode: 'placeStation' })), ['done']);
});

// Electrification is a task of its own: its choices, the range guidance and its only finish are in
// the bar, whatever mode the map is in.
test('electrification shows its three states, the range guidance and one done', () => {
    const model = workBarModel({ mode: 'explore', electrification: { trackName: 'Trasa 2', choice: 'contact_line', rangeStart: null } });
    assert.equal(model.visible, true);
    assert.equal(model.title, 'Elektrifikacija · Trasa 2');
    assert.deepEqual(ids(model), ['electrification:contact_line', 'electrification:no', 'electrification:unknown', 'done']);
    assert.deepEqual(model.actions.slice(0, 3).map(action => action.pressed), [true, false, false]);
    assert.match(model.hint, /kliknite dionicu/);
    const ranged = workBarModel({ mode: 'explore', electrification: { trackName: 'Trasa 2', choice: 'no', rangeStart: 2 } });
    assert.match(ranged.hint, /Početni čvor: 3/);
});

test('Esc while drawing pauses first, asks second, and leaves only an empty drawing', () => {
    assert.equal(escapeIntent({ mode: 'drawLine', draftPoints: 0 }), 'leave');
    assert.equal(escapeIntent({ mode: 'drawLine', draftPoints: 2, penLifted: false }), 'lift-pen');
    assert.equal(escapeIntent({ mode: 'drawLine', draftPoints: 2, penLifted: true }), 'ask');
    assert.equal(escapeIntent({ mode: 'edit', draftPoints: 2 }), 'none');
});

test('the planner loads the work bar model before its view, and both before transit.js', () => {
    const html = readFileSync(new URL('../web/transit.html', import.meta.url), 'utf8');
    const at = (name) => html.indexOf(`src="${name}`);
    assert.ok(at('work-bar-state.js') > 0);
    assert.ok(at('work-bar-state.js') < at('work-bar.js'));
    assert.ok(at('work-bar.js') < at('transit.js'));
    assert.ok(at('route-edit-midpoints.js') > 0 && at('route-edit-midpoints.js') < at('route-edit.js'));
});

test('tool buttons: choosing a gauge leaves only the choice, shown pressed', () => {
    const model = toolButtonsModel({ canEdit: true, mode: 'explore', picking: true, hasTracks: true, hasSelectedTrack: true, referenceRailAvailable: true });
    assert.equal(model.track.active, true);
    assert.equal(model.track.enabled, true);
    for (const name of ['station', 'routeEdit', 'electrification', 'reference']) {
        assert.equal(model[name].enabled, false, name);
        assert.match(model[name].title, /širinu kolosijeka/);
    }
});

// The tools only start tasks; finishing one belongs to the work bar. So a button never turns into
// "Završi" or "Gotovo": the task under way keeps its name and is shown pressed.
test('tool buttons: the task under way keeps its name and is pressed, never a second finish', () => {
    const states = [
        { mode: 'drawLine', hasTracks: true },
        { mode: 'placeStation', hasTracks: true },
        { mode: 'edit', hasTracks: true },
        { mode: 'explore', hasTracks: true, hasSelectedTrack: true, electrificationActive: true },
    ];
    for (const state of states) {
        const model = toolButtonsModel({ canEdit: true, ...state });
        const labels = Object.values(model).map(tool => tool.label).filter(Boolean);
        assert.deepEqual(labels.filter(label => /Završi|Gotovo|Odustani/.test(label)), [], state.mode);
    }
    const drawing = toolButtonsModel({ canEdit: true, mode: 'drawLine', hasTracks: true, referenceRailAvailable: true });
    assert.deepEqual([drawing.track.label, drawing.track.active], ['＋ Nova trasa', true]);
    // The other tools end the drawing (asking first), so they stay usable.
    assert.equal(drawing.station.enabled, true);
    assert.equal(drawing.routeEdit.enabled, true);
    assert.equal(drawing.electrification.enabled, false, 'needs a selected route');
    assert.equal(drawing.reference.enabled, true);
    assert.match(drawing.reference.title, /podlogu za spajanje/, 'a usable button keeps its hint');
    const electrifying = toolButtonsModel({ canEdit: true, mode: 'explore', hasTracks: true, electrificationActive: true });
    assert.deepEqual([electrifying.electrification.label, electrifying.electrification.active], ['⚡ Elektrifikacija', true]);
});

test('tool buttons: stations and network editing need a route', () => {
    const empty = toolButtonsModel({ canEdit: true, mode: 'explore', hasTracks: false });
    assert.equal(empty.track.enabled, true);
    assert.equal(empty.station.enabled, false);
    assert.equal(empty.routeEdit.enabled, false);
    assert.equal(empty.routeEdit.title, 'Nacrtajte prvo trasu.');
    const network = toolButtonsModel({ canEdit: true, mode: 'explore', hasTracks: true });
    assert.equal(network.station.enabled, true);
    assert.equal(network.routeEdit.enabled, true);
    assert.equal(network.electrification.enabled, false, 'needs a selected route');
    // A task already under way stays shown, even with no route left.
    const placing = toolButtonsModel({ canEdit: true, mode: 'placeStation', hasTracks: false });
    assert.deepEqual([placing.station.active, placing.station.enabled], [true, true]);
    const editing = toolButtonsModel({ canEdit: true, mode: 'edit', hasTracks: false });
    assert.deepEqual([editing.routeEdit.active, editing.routeEdit.enabled], [true, true]);
});

test('tool buttons: a project that cannot be edited disables them all', () => {
    const model = toolButtonsModel({ canEdit: false, mode: 'explore', hasTracks: true, hasSelectedTrack: true, referenceRailAvailable: true });
    for (const name of ['track', 'station', 'routeEdit', 'electrification', 'reference']) {
        assert.equal(model[name].enabled, false, name);
    }
});
