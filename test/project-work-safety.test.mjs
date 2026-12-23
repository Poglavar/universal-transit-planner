// What the planner must never do to someone's work: run markup out of a message, replace work that
// was started meanwhile, or let a late answer land on another project. The functions are the page's
// own, cut out of transit.js and run against small stand-ins.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../web/transit.js', import.meta.url), 'utf8');
const noop = () => {};

function cut(...names) {
    return names.map(name => {
        const start = source.search(new RegExp(`^(async )?function ${name}\\(`, 'm'));
        assert.notEqual(start, -1, `${name} exists`);
        return source.slice(start, source.indexOf('\n}\n', start) + 3);
    }).join('\n');
}

test('a message is shown as text, whatever it contains', () => {
    const shown = [];
    const element = () => {
        const node = { children: [], addEventListener: noop, remove: noop, appendChild(child) { this.children.push(child); } };
        Object.defineProperty(node, 'innerHTML', { set() { assert.fail('a message was inserted as markup'); } });
        return node;
    };
    const context = vm.createContext({
        I18N: { translateText: text => text }, gameLog: [], simHour: 0, formatSimTime: String, window: {},
        isStation3DMapSuspended: () => false, setTimeout: noop, Date,
        document: { createElement: element },
        toastContainer: { children: [], appendChild: toast => shown.push(toast) },
    });
    vm.runInContext(cut('showToast'), context);
    const hostile = 'Linija <img src=x onerror=alert(1)> ne postoji.';
    context.showToast(hostile, true);
    assert.equal(shown[0].textContent, hostile);
});

function loader(overrides = {}) {
    const events = [];
    const replies = new Map();
    const context = vm.createContext({
        window: {}, ui: (en) => en, API_BASE_URL: '', projectLoadToken: 0, savedProjectId: null, projectDirty: false,
        currentMode: 'explore', hasDraftLine: () => false,
        project: { tracks: [], stations: [] },
        loadingDiv: { classList: { add: () => events.push('hide spinner'), remove: noop } },
        setStatusMessage: (text, isError) => { if (isError) events.push(`error: ${text}`); },
        refreshChainageButton: noop, scheduleTrackProblemOutlines: noop, console: { error: noop },
        PRICING_API: { clearObjectCosts: scope => events.push(`clear ${scope}`), objectCostScope: id => id ?? 'draft' },
        fetch: url => { const reply = Promise.withResolvers(); replies.set(url.split('/').at(-1), reply); return reply.promise; },
        normalizeSavedProjectData: data => data,
        // Stops the load where it would start replacing the project on screen.
        clearExistingProject() { events.push(`replace with ${context.savedProjectId}`); throw new Error('stop'); },
        ...overrides,
    });
    vm.runInContext(cut('plannerHoldsWork', 'loadSavedProject'), context);
    return { context, events, answer: id => replies.get(String(id)).resolve({ ok: true, json: async () => ({ project_data: {} }) }) };
}

test('the project chosen last wins, however slowly the first one answers', async () => {
    const { context, events, answer } = loader();
    const first = context.loadSavedProject(1);
    const second = context.loadSavedProject(2);
    answer(2);
    await second;
    answer(1);
    assert.equal(await first, false);
    assert.deepEqual(events.filter(event => event.startsWith('replace')), ['replace with 2']);
    assert.equal(events.filter(event => event === 'hide spinner').length, 1, 'only the load on screen ends the spinner');
});

test('the default project never replaces work started while it loads', async () => {
    for (const start of [
        context => { context.currentMode = 'drawLine'; },
        context => { context.project.tracks.push({}); },
        context => { context.projectDirty = true; },
    ]) {
        const { context, events, answer } = loader();
        const loading = context.loadSavedProject(7, null, { automatic: true });
        start(context);
        answer(7);
        assert.equal(await loading, false);
        assert.deepEqual(events, ['hide spinner']);
    }
    const { context, events, answer } = loader();
    const loading = context.loadSavedProject(7, null, { automatic: true });
    answer(7);
    await loading;
    assert.ok(events.includes('replace with 7'), 'an untouched planner still opens it');
});

test('draft prices end with the draft, and a saved project keeps its own', async () => {
    const draft = loader({ project: { tracks: [{}], stations: [] } });
    const loading = draft.context.loadSavedProject(3);
    draft.answer(3);
    await loading;
    assert.ok(draft.events.includes('clear draft'));

    const saved = loader({ savedProjectId: 9, project: { tracks: [{}], stations: [] } });
    const next = saved.context.loadSavedProject(3);
    saved.answer(3);
    await next;
    assert.ok(!saved.events.some(event => event.startsWith('clear')));
});

function catchments() {
    const requests = [];
    const summaries = [];
    const station = { trackId: 1, latlng: [45.8, 15.9], walkMinutes: 10 };
    const context = vm.createContext({
        project: { stations: [station] }, minutes: 10, selectedObject: null, PassengerDemand: undefined,
        stationCatchmentRefreshToken: 0, sidebarOpen: false, _stationById: new Map(), window: { __networkReach: { original: () => null } },
        map: { removeLayer: noop }, beginCatchmentBusy: noop, endCatchmentBusy: noop, console: { error: noop },
        setStatusMessage: noop, refreshSelectedObjectDetails: noop, syncSelectedStationCatchmentHighlight: noop,
        getCurrentWalkMinutes: () => context.minutes,
        createStationCatchmentLayer: polygon => ({ polygon }),
        fetchCachedStationCatchment: (lat, lng, minutes) => {
            const reply = Promise.withResolvers();
            requests.push({ lat, minutes, reply });
            return reply.promise;
        },
        updateProjectSummary: options => summaries.push(options),
    });
    vm.runInContext(cut('claimStationCatchment', 'refreshTrackStationCatchments', 'applyStationCatchmentData',
        'recalculatePlacedStationsForCurrentWalkTime'), context);
    const answer = (index, polygon) => requests[index].reply.resolve({ catchmentPolygon: polygon, catchmentPopulation: 1, catchmentJobs: 1 });
    return { context, station, requests, summaries, answer };
}

test('a walking area asked for one project never lands on the next', async () => {
    const { context, station, summaries, answer } = catchments();
    const refreshing = context.refreshTrackStationCatchments({ id: 1 });
    context.project.stations = [{ trackId: 1, latlng: [45, 15], walkMinutes: 10 }];
    answer(0, 'late');
    await refreshing;
    assert.equal(station.catchmentLayer ?? null, null);
    assert.deepEqual(summaries, []);
});

test('a station moved during a walking-time change gets the new place and the new time', async () => {
    const { context, station, requests, answer } = catchments();
    context.minutes = 15;
    const recalculating = context.recalculatePlacedStationsForCurrentWalkTime();
    station.latlng = [45.9, 15.9];
    const moving = context.refreshTrackStationCatchments({ id: 1 });
    assert.deepEqual(requests.map(({ lat, minutes }) => [lat, minutes]), [[45.8, 15], [45.9, 15]]);
    answer(1, 'new place');
    await moving;
    answer(0, 'old place');
    await recalculating;
    assert.equal(station.catchmentPolygon, 'new place');
    assert.equal(station.walkMinutes, 15);
});

test('renaming a station is a change to save; closing the field is not', () => {
    for (const [typed, expected] of [['Britanski trg', 1], ['Ilica', 0]]) {
        let dirty = 0;
        const station = { id: 4, name: 'Ilica' };
        const field = { value: typed, classList: { add: noop, remove: noop } };
        const context = vm.createContext({
            editingStationTitleId: 4, project: { stations: [station] }, selectedObject: { type: 'station', id: 4 },
            getActiveSelectionRoot: () => ({ querySelector: () => field }),
            normalizeStationName: name => name, getStationDisplayName: ({ name }) => name,
            refreshStationMarkerPresentation: noop, setStatusMessage: noop, markProjectDirty: () => { dirty += 1; },
        });
        vm.runInContext(cut('stopStationTitleEdit'), context);
        context.stopStationTitleEdit(true);
        assert.equal(dirty, expected);
        assert.equal(station.name, typed);
    }
});
