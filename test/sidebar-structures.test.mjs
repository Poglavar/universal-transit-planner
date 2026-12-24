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
        CAPABILITIES: { terrain: true }, sidebarSelectedId: null, selectedObject: null, profileClosedFor: null,
        structuresProfile: null, routeEditFocusTrack: null,
        hasDraftLine: () => false,
        trackHasFreshAslProfile: t => !!t.verticalProfile, I18N: { t: key => key },
        setStatusMessage: message => calls.push(message),
        hidePlannerCabHint() {}, setElevationDockExpanded() {}, updateElevationDock() {},
        startHeightEditing(track) { scope.routeEditFocusTrack=track; calls.push(['edit',track.id]); },
        setMode(mode) { scope.currentMode=mode; calls.push(['mode',mode]); },
        deselectObject() { scope.selectedObject=null; },
        selectObject(type,id,ref) { scope.selectedObject={type,id,ref}; calls.push(['select',id]); },
        openCivilObjectsPanel(list) { scope.open=true; scope.list=list; calls.push('panel'); },
        isCivilObjectsPanelOpen: () => scope.open, L: { latLngBounds: ll => ll },
        fitCivilObjectBounds: bounds => calls.push(['fit',bounds]),
        requestAnimationFrame: callback => { scope.frame = callback; },
    };
    vm.runInNewContext(['elevationDockTargetTrack','chainageTrack','closeStructuresProfile','openListWithProfile','openTrackList']
        .map(fn).join('\n'),scope);
    return { scope, calls, solved, other };
}

test('the sidebar and shared links open the same structures and elevation view', () => {
    const sidebar = source('planner-sidebar.js');
    assert.match(sidebar, /files\.prepend\(viewer,\s*ugt\)/);
assert.match(transit, /openTrackList\(button\.dataset\.trackTool, track\);/);
    const deepLink=transit.slice(transit.indexOf("const list = urlParams.has('chainage')"));
    assert.match(deepLink,/openListWithProfile\(list, track, !openedWithMapView\)/);
    const {scope,calls,solved}=fixture();
    scope.openTrackList('structures');
    scope.frame();
    assert.equal(scope.elevationDockTargetTrack(),solved);
    assert.equal(scope.currentMode,'explore','looking at structures does not start editing');
    assert.deepEqual(calls,['panel',['fit',solved.latlngs]]);
});

test('selected track wins on a multi-track project, and closing early cancels auto-fit', () => {
    const {scope,calls,other}=fixture();
    scope.sidebarSelectedId={type:'track',id:other.id};
    scope.openTrackList('structures');
    assert.equal(scope.elevationDockTargetTrack(),other);
    scope.open=false;
    scope.frame();
    assert.deepEqual(calls,['panel']);
});

test('the button on a row opens the structures of that track', () => {
    const {scope,other}=fixture();
    scope.openTrackList('structures',other);
    assert.equal(scope.elevationDockTargetTrack(),other);
    assert.equal(scope.list,'structures');
});

test('chainage opens the same way, in the same panel', () => {
    const {scope,calls,other}=fixture();
    scope.openTrackList('chainage',other);
    assert.equal(scope.list,'chainage');
    assert.equal(scope.elevationDockTargetTrack(),other);
    assert.equal(scope.currentMode,'explore');
    assert.deepEqual(calls,['panel']);
});

test('an active edit goes on, with the heights of the chosen track', () => {
    const {scope,calls,other}=fixture();
    scope.currentMode='edit';
    scope.openTrackList('structures',other);
    scope.frame();
    assert.deepEqual(calls,[['edit',other.id],'panel',['fit',other.latlngs]]);
    calls.length=0;
    scope.closeStructuresProfile();
    assert.deepEqual(calls,[]);
    assert.equal(scope.currentMode,'edit');
});

test('an unfinished track is preserved and an empty project opens nothing', () => {
    const {scope,calls}=fixture();
    scope.hasDraftLine=()=>true;
    scope.openTrackList('structures');
    assert.deepEqual(calls,['finishTrackHint']);
    scope.hasDraftLine=()=>false;
    scope.project.tracks=[];
    scope.openTrackList('structures');
    assert.deepEqual(calls,['finishTrackHint']);
});

test('closing the structures hides their heights and selects the earlier track again', () => {
    const {scope,calls,solved,other}=fixture();
    scope.selectedObject={type:'track',id:solved.id,ref:solved};
    scope.openTrackList('structures',other);
    scope.openTrackList('structures',other);
    calls.length=0;
    scope.closeStructuresProfile();
    assert.deepEqual(calls,[['select',solved.id]]);
    scope.selectedObject=null;
    scope.closeStructuresProfile();
    assert.equal(scope.elevationDockTargetTrack(),null);
    assert.equal(calls.length,1);
});

test('editing begun from the heights stays when the list closes', () => {
    const {scope,calls,other}=fixture();
    scope.openTrackList('structures',other);
    scope.startHeightEditing(other); scope.currentMode='edit';
    calls.length=0;
    scope.closeStructuresProfile();
    assert.deepEqual(calls,[]);
    assert.equal(scope.elevationDockTargetTrack(),other);
});
