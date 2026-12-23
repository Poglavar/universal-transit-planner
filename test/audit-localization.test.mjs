import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { resolveProposalViewers } from '../scripts/lib/proposal-viewers.mjs';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const [catalogue, transit, cab, leaderboard, html, viewerLink, zagrebManifest, viewerCatalog] = await Promise.all([
    read('web/i18n.js'), read('web/transit.js'), read('web/planner-cab-hint.js'),
    read('web/leaderboard.js'), read('web/leaderboard.html'),
    read('web/relief-viewer-link.js'), read('config/cities/zagreb.json'), read('config/proposal-viewers.json'),
]);
function i18n(language) {
    const module = { exports: {} };
    vm.runInNewContext(catalogue, { module, window: { location: { search: `?lang=${language}` } }, URL, URLSearchParams });
    return module.exports;
}
function body(name, next) {
    return transit.slice(transit.indexOf(`function ${name}`), transit.indexOf(`function ${next}`));
}
function button() {
    return { classList: { toggle() {} }, attributes: {}, setAttribute(k, v) { this.attributes[k] = v; } };
}
const workBarState = await read('web/work-bar-state.js');
for (const language of ['en', 'hr']) {
    // The pencil button toggles Browse <-> Edit and keeps its localized label and pressed state.
    test(`${language}: edit toggle button label and accessible state survive repeated toggles`, () => {
        const pencil = button();
        const window = {};
        vm.runInNewContext(workBarState, { module: undefined, globalThis: window });
        const context = vm.createContext({
            window, I18N: i18n(language), projectLifecyclePolicy: () => ({ canEdit: true }),
            editUnlocked: false,
            toggleMapActionsBtn: pencil,
        });
        vm.runInContext(body('syncMapActionButtons()', 'setDraftGauge('), context);
        for (const unlocked of [false, true, false]) {
            context.editUnlocked = unlocked;
            vm.runInContext('syncMapActionButtons()', context);
            assert.equal(pencil.attributes['aria-label'], context.I18N.t('editNetworkLabel'));
            assert.equal(pencil.attributes['aria-pressed'], String(unlocked));
            assert.equal(pencil.disabled, false);
        }
    });
    test(`${language}: the viewer button is named after its viewer, and greyed with the reason where there is none`, () => {
        const linkModule = { exports: {} };
        vm.runInNewContext(viewerLink, { module: linkModule });
        const zagreb = JSON.parse(zagrebManifest);
        const viewers = resolveProposalViewers(zagreb, JSON.parse(viewerCatalog));
        const inCity = { tracks: [{ latlngs: [[45.8131, 15.9772], [45.80, 15.99]] }], stations: [] };
        // One end in Karlovac: past the city map, inside Croatia.
        const leavesCity = { tracks: [{ latlngs: [[45.8131, 15.9772], [45.487, 15.548]] }], stations: [] };
        const inVienna = { tracks: [{ latlngs: [[48.2082, 16.3738], [48.21, 16.38]] }], stations: [] };
        const context = vm.createContext({
            I18N: i18n(language), openReliefViewerBtn: {}, savedProjectId: null, projectDirty: false,
            ReliefViewerLink: linkModule.exports, CITY_CONFIG: { ...zagreb, proposalViewers: viewers }, project: inCity,
            CAPABILITIES: { station3d: true },
        });
        for (const name of ['proposalViewerForProject()', 'refreshReliefViewerButton()']) {
            const start = transit.indexOf(`function ${name}`);
            vm.runInContext(transit.slice(start, transit.indexOf('\n}', start) + 2), context);
        }
        const [cityMap, relief] = viewers.map(viewer => viewer.label[language]);
        const none = context.I18N.t('proposalViewerGeneric');
        const noViewer = `${context.I18N.t('noProposalViewerHint')} ${context.I18N.t('plannerOwn3dHint')}`;
        for (const [project, id, dirty, name, key, cityViewers = viewers] of [
            [inCity, null, false, cityMap, 'saveReliefProjectHint'],
            [inCity, 7, true, cityMap, 'saveReliefChangesHint'],
            [inCity, 7, false, cityMap, 'openReliefHint'],
            [leavesCity, 7, false, relief, 'openReliefHint'],
            [leavesCity, null, false, relief, 'saveReliefProjectHint'],
            [inVienna, 7, false, none, 'noProposalViewerHint'],
            // A city with no viewer set up at all: greyed, not hidden, until one is configured.
            [inCity, 7, false, none, 'noProposalViewerHint', []],
        ]) {
            Object.assign(context, { project, savedProjectId: id, projectDirty: dirty });
            context.CITY_CONFIG = { ...zagreb, proposalViewers: cityViewers };
            vm.runInContext('refreshReliefViewerButton()', context);
            assert.equal(context.openReliefViewerBtn.textContent, name);
            assert.equal(context.openReliefViewerBtn.title,
                key === 'noProposalViewerHint' ? noViewer : context.I18N.t(key, { viewer: name }));
            assert.equal(context.openReliefViewerBtn.disabled, key !== 'openReliefHint');
        }
        // Without the planner's own 3D there is no "Vidi" or "U kabinu" to point to.
        context.CAPABILITIES = { station3d: false };
        vm.runInContext('refreshReliefViewerButton()', context);
        assert.equal(context.openReliefViewerBtn.title, context.I18N.t('noProposalViewerHint'));
        assert.equal(context.openReliefViewerBtn.disabled, true);
        assert.match(context.I18N.t('openReliefHint', { viewer: relief }), new RegExp(relief));
    });
}
test('cab hint uses the selected language for keyboard and touch, and hides without a train', () => {
    const module = { exports: {} };
    vm.runInNewContext(cab, { module });
    const hint = module.exports.plannerCabHint;
    assert.equal(hint({ hasTrain: false, language: 'en' }), null);
    assert.equal(hint({ hasTrain: true, language: 'en' }).lead, 'Press');
    assert.equal(hint({ hasTrain: true, language: 'en' }).key, 'K');
    assert.equal(hint({ hasTrain: true, language: 'en', coarsePointer: true }).lead, 'Tap the train icon to enter the cab');
    assert.equal(hint({ hasTrain: true, language: 'hr' }).lead, 'Pritisni');
    assert.match(transit, /coarsePointer:[^\n]+\n\s*language: UI_LANGUAGE/);
});
test('heatmap activity and leaderboard loading/disabled values use named messages', () => {
    const en = i18n('en');
    assert.equal(en.t('heatmapPopulationStatus', { count: '1,234' }), 'Heatmap: 1,234 buildings with population data.');
    assert.equal(en.t('heatmapJobsStatus', { count: 7 }), 'Heatmap: 7 buildings with jobs data.');
    assert.match(transit, /field === 'residents' \? 'heatmapPopulationStatus' : 'heatmapJobsStatus'/);
    assert.equal(en.t('loading'), 'Loading…');
    assert.equal(en.t('comingSoon'), 'Coming soon');
    assert.equal(i18n('hr').t('comingSoon'), 'Uskoro');
    assert.equal((html.match(/data-i18n="loading"/g) || []).length, 2);
    assert.equal((leaderboard.match(/i18n.t\('loading'\)/g) || []).length, 5);
    assert.match(leaderboard, /const lockedValue = isFixed \? `×\$\{field.fixedValue\}` : i18n.t\('comingSoon'\)/);
});

test('ranking help explains background updates, 10-minute default and walk-time slider in both languages', () => {
    assert.match(html, /ažurira u pozadini[\s\S]*10 min hodanja[\s\S]*klizačem/);
    assert.match(catalogue, /updates in the background[\s\S]*10-minute walk[\s\S]*slider/);
});

// Both pages ask for the same revision of the message catalogue, and every script that uses it is
// requested with a version, so a changed file is never served from a browser's cache.
test('both entrypoints request the matching localization revision instead of cached scripts', async () => {
    const plannerHtml = await read('web/transit.html');
    const version = (page, script) => page.match(new RegExp(`src="${script.replace('.', '\\.')}\\?v=(\\d{8}-\\d+)"`))?.[1];
    assert.ok(version(plannerHtml, 'i18n.js'), 'i18n.js');
    assert.equal(version(html, 'i18n.js'), version(plannerHtml, 'i18n.js'));
    for (const [page, scripts] of [
        [plannerHtml, ['transit.js', 'planner-cab-hint.js', 'work-bar-state.js', 'work-bar.js']],
        [html, ['leaderboard.js']],
    ]) {
        for (const script of scripts) assert.ok(version(page, script), script);
    }
});

// A message shown in English must have English text: both languages at the call, or a catalogue entry.
test('no planner message exists only in Croatian', async () => {
    const { translateText } = i18n('en');
    const literal = /'[^'\n]*'|`[^`]*`/g;
    const croatianOnly = [];
    for (const file of ['transit', 'budget-game', 'game-replay', 'route-edit', 'work-bar', 'planner-sidebar']) {
        const code = (await read(`web/${file}.js`)).replace(/^\s*(?:\/\/|\*|<!--).*$/gm, '');
        // Take out ui(...) with everything inside it.
        let rest = '';
        for (let at = 0; at < code.length;) {
            const call = code.slice(at).search(/\bui\(/);
            if (call < 0) { rest += code.slice(at); break; }
            rest += code.slice(at, at + call);
            at += call + 2;
            let depth = 0;
            do {
                if (code[at] === '(') depth += 1;
                if (code[at] === ')') depth -= 1;
                at += 1;
            } while (depth > 0 && at < code.length);
        }
        for (const [quoted] of rest.matchAll(literal)) {
            const text = quoted.slice(1, -1).replace(/\$\{[^}]*\}/g, '7').trim();
            if (/[čćžšđ]/i.test(text) && !/[<>;]/.test(text) && translateText(text) === text) croatianOnly.push(`${file}: ${text}`);
        }
    }
    assert.deepEqual(croatianOnly, []);
});
