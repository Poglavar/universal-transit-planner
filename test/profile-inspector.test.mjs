// Unit tests for the height strip's inspector (web/planner-grade/profile-inspector.js): the
// texts for a selected node or station, chainage as "2+340", the ± steps and typed heights.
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

const hr = load('i18n.js', { window: { location: { search: '?lang=hr' } } }).t;
const en = load('i18n.js', { window: { location: { search: '?lang=en' } } }).t;
const inspector = load('planner-grade/profile-inspector.js');
const plain = (value) => JSON.parse(JSON.stringify(value));

test('chainage reads as kilometres + metres', () => {
    assert.equal(inspector.formatChainage(2340), '2+340');
    assert.equal(inspector.formatChainage(45.4), '0+045');
    assert.equal(inspector.formatChainage(1999.6), '2+000');
    assert.equal(inspector.formatChainage(null), '');
});

test('a station reads with its name, the ground and its depth', () => {
    const model = plain(inspector.inspectorModel({
        kind: 'station', name: 'Stanica 1', displayDM: 2340, elevAslM: 112.4, terrainAslM: 108.1, dM0: 2300, dM1: 2380,
    }, hr, 'hr'));
    assert.deepEqual(model, {
        kind: 'station',
        title: 'Stanica 1 · 2+340',
        facts: 'Teren 108,1 m · 4,3 m iznad terena',
        value: '112,4',
        showRemove: false,
        removable: false,
        removeTitle: '',
    });
});

test('a node below ground says so, and offers removal unless it is a route end', () => {
    const node = { kind: 'node', displayDM: 120, elevAslM: 95, terrainAslM: 107.04, removable: true };
    const model = inspector.inspectorModel(node, en, 'en');
    assert.equal(model.title, 'Height node · 0+120');
    assert.equal(model.facts, 'Ground 107.0 m · 12.0 m below ground');
    assert.equal(model.value, '95.0');
    assert.equal(model.removable, true);
    const end = inspector.inspectorModel({ ...node, removable: false }, hr, 'hr');
    assert.equal(end.showRemove, true);
    assert.equal(end.removable, false);
    assert.equal(end.removeTitle, 'Krajnji čvorovi trase ostaju');
});

test('on the ground it says so; without terrain it says nothing about the ground', () => {
    const level = inspector.inspectorModel({ kind: 'node', displayDM: 0, elevAslM: 108.12, terrainAslM: 108.1 }, hr, 'hr');
    assert.equal(level.facts, 'Teren 108,1 m · u razini terena');
    const noGround = inspector.inspectorModel({ kind: 'node', displayDM: 0, elevAslM: 108, terrainAslM: null }, hr, 'hr');
    assert.equal(noGround.facts, '');
    assert.equal(inspector.inspectorModel(null, hr, 'hr'), null);
});

test('one tap moves 0,1 m, Shift 0,5 m, and lands on a whole decimetre', () => {
    assert.equal(inspector.steppedElevation(112.4, 1), 112.5);
    assert.equal(inspector.steppedElevation(112.4, -1, true), 111.9);
    assert.equal(inspector.steppedElevation(112.43, 1), 112.5);
    assert.equal(inspector.steppedElevation(0.1 + 0.2, 1), 0.4);
    assert.equal(inspector.steppedElevation(null, 1), null);
    assert.equal(inspector.steppedElevation(100, 0), null);
});

test('a typed height is read with a comma or a point', () => {
    assert.equal(inspector.parseMetres('112,4'), 112.4);
    assert.equal(inspector.parseMetres(' 112.4 '), 112.4);
    assert.equal(inspector.parseMetres('−3,5'), -3.5);
    assert.equal(inspector.parseMetres('12 m'), null);
    assert.equal(inspector.parseMetres(''), null);
});

test('every text is translated in both languages', () => {
    for (const [t, language] of [[hr, 'hr'], [en, 'en']]) {
        for (const selection of [
            { kind: 'station', name: '', displayDM: 10, elevAslM: 100, terrainAslM: 90 },
            { kind: 'node', displayDM: 10, elevAslM: 80, terrainAslM: 90, removable: true },
            { kind: 'node', displayDM: 10, elevAslM: 90, terrainAslM: 90 },
        ]) {
            const texts = Object.values(inspector.inspectorModel(selection, t, language)).join(' ');
            assert.doesNotMatch(texts, /profileInspector\w+|\{\w+\}/, texts);
        }
    }
    for (const key of ['profileInspectorLower', 'profileInspectorRaise', 'profileInspectorElevation',
        'profileInspectorRemoveNode', 'profileInspectorStationMoves', 'profileExpand', 'profileCollapse']) {
        assert.notEqual(hr(key), key);
        assert.notEqual(en(key), key);
    }
});
