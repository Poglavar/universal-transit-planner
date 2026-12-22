// Unit tests for the planner's minimal floating editing controls
// (web/work-bar-state.js): floating Undo icon (only when canUndo), Browse <->
// Edit pencil toggle, touch-only draw pill, and Esc intent.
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
const undoButtonModel = (state) => plain(api.undoButtonModel(state, t));
const editToggleModel = (state) => plain(api.editToggleModel(state, t));
const touchDrawModel = (state) => plain(api.touchDrawModel(state, t));
const { escapeIntent } = api;

test('every text the floating controls show has a translation', () => {
    const texts = [
        ...Object.values(undoButtonModel({ canUndo: true, undoLabel: 'dodavanje čvora' })),
        ...Object.values(editToggleModel({ canEdit: true, editUnlocked: true })),
        ...Object.values(editToggleModel({ canEdit: false, editUnlocked: false })),
        ...Object.values(touchDrawModel({ mode: 'drawLine', draftPoints: 1, centerTarget: true, snapJoins: true })),
        ...Object.values(touchDrawModel({ mode: 'drawLine', draftPoints: 0, centerTarget: true, snapJoins: false })),
    ].filter(value => typeof value === 'string');
    assert.deepEqual(texts.filter(text => /^[a-z]+[A-Z]\w*$/.test(text || '')), []);
});

test('floating undo button is hidden when nothing can be undone and names the step when visible', () => {
    const hidden = undoButtonModel({ canUndo: false, undoLabel: 'dodavanje čvora' });
    assert.equal(hidden.visible, false);
    assert.equal(hidden.ariaLabel, 'Poništi');

    const visible = undoButtonModel({ canUndo: true, undoLabel: 'dodavanje čvora' });
    assert.equal(visible.visible, true);
    assert.equal(visible.ariaLabel, 'Poništi: dodavanje čvora');
    assert.equal(visible.title, 'Poništi: dodavanje čvora (Ctrl/Cmd+Z)');
});

test('edit toggle reflects Browse vs Edit state and disables on locked projects', () => {
    assert.deepEqual(editToggleModel({ canEdit: true, editUnlocked: false }), {
        enabled: true,
        active: false,
        ariaLabel: 'Uredi mrežu',
        title: 'Uredi mrežu',
    });
    assert.deepEqual(editToggleModel({ canEdit: true, editUnlocked: true }), {
        enabled: true,
        active: true,
        ariaLabel: 'Uredi mrežu',
        title: 'Uredi mrežu',
    });
    assert.deepEqual(editToggleModel({ canEdit: false, editUnlocked: true }), {
        enabled: false,
        active: false,
        ariaLabel: 'Uredi mrežu',
        title: 'Ovaj projekt nije moguće uređivati.',
    });
});

test('touch draw pill and centre target appear only while drawing on coarse-pointer screens', () => {
    assert.equal(touchDrawModel({ mode: 'explore', centerTarget: true }).visible, false);
    assert.equal(touchDrawModel({ mode: 'drawLine', centerTarget: false }).visible, false);

    const adding = touchDrawModel({ mode: 'drawLine', draftPoints: 1, centerTarget: true, snapJoins: false });
    assert.equal(adding.visible, true);
    assert.equal(adding.showCenterTarget, true);
    assert.equal(adding.label, '＋ Dodaj točku');

    const joining = touchDrawModel({ mode: 'drawLine', draftPoints: 1, centerTarget: true, snapJoins: true });
    assert.equal(joining.label, '✓ Spoji i završi');

    const firstPoint = touchDrawModel({ mode: 'drawLine', draftPoints: 0, centerTarget: true, snapJoins: true });
    assert.equal(firstPoint.label, '＋ Dodaj točku');
});

test('Esc while drawing pauses first, asks second, and leaves only an empty drawing', () => {
    assert.equal(escapeIntent({ mode: 'drawLine', draftPoints: 0 }), 'leave');
    assert.equal(escapeIntent({ mode: 'drawLine', draftPoints: 2, penLifted: false }), 'lift-pen');
    assert.equal(escapeIntent({ mode: 'drawLine', draftPoints: 2, penLifted: true }), 'ask');
    assert.equal(escapeIntent({ mode: 'edit', draftPoints: 2 }), 'none');
});

test('the planner loads the work bar model before its view, without any expanding edit bar', () => {
    const html = readFileSync(new URL('../web/transit.html', import.meta.url), 'utf8');
    const at = (name) => html.indexOf(`src="${name}`);
    assert.ok(at('work-bar-state.js') > 0);
    assert.ok(at('work-bar-state.js') < at('work-bar.js'));
    assert.ok(at('work-bar.js') < at('transit.js'));
    assert.ok(at('route-edit-midpoints.js') > 0 && at('route-edit-midpoints.js') < at('route-edit.js'));
    assert.equal(html.includes('id="undoMapAction"'), true);
    assert.equal(html.includes('id="toggleMapActions"'), false);
    assert.equal(html.includes('id="touchDrawPill"'), true);
    assert.equal(html.includes('id="mapActionPanel"'), false);
    assert.equal(html.includes('id="workBarActions"'), false);
    assert.equal(html.includes('id="toggleTrackDrawing"'), false);
    assert.equal(html.includes('id="toggleStationPlacement"'), false);
    assert.equal(html.includes('id="workBar"'), false);
    assert.equal(html.includes('id="mapGaugePicker"'), false);
});
