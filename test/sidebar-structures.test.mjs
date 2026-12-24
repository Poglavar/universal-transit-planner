import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = name => readFileSync(new URL('../web/' + name, import.meta.url), 'utf8');
const transit = source('transit.js');
function fn(name) {
    const start = transit.indexOf('function ' + name + '(');
    assert.ok(start >= 0, 'Missing ' + name);
    return transit.slice(start, transit.indexOf('\n}', start) + 2);
}

function fixture() {
    const solved = { id: 21, latlngs: [[1,1],[2,2]], verticalProfile: { elevAslM: [1,2] } };
    const other = { ...solved, id: 25, latlngs: [[3,3],[4,4]] };
    const calls = [];
    const scope = {
        project: { tracks: [solved, other] }, currentMode: 'explore',
        CAPABILITIES: { terrain: true }, sidebarSelectedId: null,
        hasDraftLine: () => false, elevationDockTargetTrack: () => scope.focus,
        trackHasFreshAslProfile: t => !!t.verticalProfile, I18N: { t: key => key },
        setStatusMessage: message => calls.push(message),
        hidePlannerCabHint: () => {}, setElevationDockExpanded: state => calls.push(['expanded',state]),
        startHeightEditing(track) { scope.focus=track; calls.push(['edit',track.id]); },
        openCivilObjectsPanel() { scope.open=true; calls.push('panel'); },
        isCivilObjectsPanelOpen: () => scope.open, L: { latLngBounds: ll => ll },
        fitCivilObjectBounds: bounds => calls.push(['fit',bounds]),
        requestAnimationFrame: callback => { scope.frame = callback; },
    };
    Object.assign(scope,{
        editUnlocked:false, selectedObject:null, structuresCameFrom:null,
        setMode(mode) { scope.currentMode=mode; calls.push(['mode',mode]); },
        setEditUnlocked(on) { scope.editUnlocked=on; scope.setMode('explore'); },
        closeSelectionDisplay() {}, selectObject: (type,id) => calls.push(['select',id]),
    });
    vm.runInNewContext([fn('chainageTrack'),fn('closeStructuresProfile'),fn('openStructuresWithProfile'),fn('openSidebarStructures')].join('\n'),scope);
    return { scope, calls, solved, other };
}

test('the sidebar and shared links open the same structures and elevation view', () => {
    const sidebar = source('planner-sidebar.js');
    assert.match(sidebar, /files\.prepend\(viewer,\s*ugt\)/);
    assert.match(transit, /dataset\.trackTool === 'structures'\) openSidebarStructures\(track\);\s+else void openChainageDialog\(track\);/);
    const deepLink=transit.slice(transit.indexOf("const structures = urlParams.get('structures')"));
    assert.match(deepLink,/openStructuresWithProfile\(track\)/);
    const {scope,calls,solved}=fixture();
    scope.openSidebarStructures();
    scope.frame();
    assert.deepEqual(calls,[['edit',solved.id],'panel',['fit',solved.latlngs]]);
});

test('selected track wins on a multi-track project, and closing early cancels auto-fit', () => {
    const {scope,calls,other}=fixture();
    scope.sidebarSelectedId={type:'track',id:other.id};
    scope.openSidebarStructures();
    scope.open=false;
    scope.frame();
    assert.deepEqual(calls,[['edit',other.id],'panel']);
});

test('the button on a row opens the structures of that track', () => {
    const {scope,calls,other}=fixture();
    scope.openSidebarStructures(other);
    assert.deepEqual(calls,[['edit',other.id],'panel']);
});

test('an active edit keeps its track and session', () => {
    const {scope,calls,other}=fixture();
    scope.currentMode='edit';
    scope.focus=other;
    scope.openSidebarStructures();
    scope.frame();
    assert.deepEqual(calls,[['expanded',true],'panel',['fit',other.latlngs]]);
});

test('an unfinished track is preserved and an empty project cannot enter editing', () => {
    const {scope,calls}=fixture();
    scope.hasDraftLine=()=>true;
    scope.openSidebarStructures();
    assert.deepEqual(calls,['finishTrackHint']);
    scope.hasDraftLine=()=>false;
    scope.project.tracks=[];
    scope.openSidebarStructures();
    assert.deepEqual(calls,['finishTrackHint']);
});

test('closing the structures puts back what was there before they opened', () => {
    const {scope,calls,solved,other}=fixture();
    scope.selectedObject={type:'track',id:solved.id,ref:solved};
    scope.openSidebarStructures(other);
    scope.currentMode='edit'; scope.editUnlocked=true;
    calls.length=0;
    scope.closeStructuresProfile();
    assert.equal(scope.editUnlocked,false);
    assert.deepEqual(calls,[['mode','explore'],['select',solved.id]]);
    calls.length=0;
    scope.closeStructuresProfile();
    assert.deepEqual(calls,[]);
});

test('closing the structures leaves editing that was already under way', () => {
    const {scope,calls,other}=fixture();
    scope.currentMode='edit'; scope.focus=other;
    scope.openSidebarStructures(other);
    calls.length=0;
    scope.closeStructuresProfile();
    assert.deepEqual(calls,[]);
    assert.equal(scope.currentMode,'edit');
});
