// The grade solver's clearance requirements: a crossing that must be passed over or under is
// pinned to a height that clears it and re-solved, within the slope limit and with stations kept
// level; one it cannot honour is reported, never silently left. Junction heights arrive as
// generated pins, kept as nodes but never saved as the user's locks.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function loadScript(relativePath, requireFn = () => { throw new Error('unexpected require'); }) {
    const module = { exports: {} };
    const url = new URL(`../web/${relativePath}`, import.meta.url);
    vm.runInNewContext(readFileSync(url, 'utf8'), { module, require: requireFn }, { filename: relativePath });
    return module.exports;
}
const roadCrossing = loadScript('planner-grade/road-crossing.js');
const selfCrossing = loadScript('planner-grade/self-crossing.js');
const tunnel = loadScript('tunnel-cover-rule.js');
const { findClearanceRequirements } = loadScript(
    'planner-grade/clearance-requirements.js',
    (name) => (name.includes('tunnel-cover') ? tunnel : name.includes('road-crossing') ? roadCrossing : selfCrossing),
);
const solver = loadScript('planner-grade/grade-solver.js');
const fixture = JSON.parse(readFileSync(new URL('./fixtures/proposal-13-jankomir.json', import.meta.url), 'utf8'));

function groundAt(points, dM) {
    let hi = 1;
    while (hi < points.length - 1 && points[hi].dM < dM) hi++;
    const a = points[hi - 1], b = points[hi];
    return a.elevAslM + (b.elevAslM - a.elevAslM) * (dM - a.dM) / (b.dM - a.dM);
}
const clearancesAt = (steps, points, dMs) => dMs.map((dM) => solver.solvedElevationAt(steps, dM) - groundAt(points, dM));
// The regime at the solver sample nearest each chainage.
const regimesAt = (steps, dMs) => [...dMs].map((dM) => steps.reduce(
    (best, step) => (Math.abs(step.dM - dM) < Math.abs(best.dM - dM) ? step : best)).regime);
const flat = (lengthM, elevAslM = 100, stepM = 20) => Array.from(
    { length: Math.round(lengthM / stepM) + 1 },
    (_, i) => ({ dM: i * stepM, elevAslM }),
);

const proposal13 = () => {
    const { requirements } = findClearanceRequirements(fixture.latlngs, { roads: fixture.roads, rails: fixture.rails });
    return {
        requirements,
        options: {
            maxGradePct: fixture.maxGradePct,
            stationCenters: fixture.stations,
            stationHalfSpanM: 30,
            clearanceRequirements: requirements,
        },
    };
};

test('proposal 13 clears Ljubljanska avenija by 5 m or more, within 6 %, with level stations', () => {
    const { requirements, options } = proposal13();
    const { dMs } = requirements[0];
    const without = solver.solveGradeProfileWithStations(fixture.terrainPoints, { ...options, clearanceRequirements: [] });
    assert.ok(clearancesAt(without.steps, fixture.terrainPoints, dMs).every((c) => c < 1),
        'without the requirement the track stays on the ground (the bug this fixes)');

    const solved = solver.solveGradeProfileWithStations(fixture.terrainPoints, options);
    for (const clearance of clearancesAt(solved.steps, fixture.terrainPoints, dMs)) {
        assert.ok(clearance >= 5, `clearance ${clearance.toFixed(2)} m`);
    }
    assert.equal(solved.violations.length, 0, JSON.stringify(solved.violations));
    const steepest = Math.max(...solved.steps.map((step) => Math.abs(step.gradePct)));
    assert.ok(steepest <= fixture.maxGradePct + 0.05, `steepest ${steepest} %`);
    for (const station of fixture.stations) {
        const a = solver.solvedElevationAt(solved.steps, station.dM0 + 1);
        const b = solver.solvedElevationAt(solved.steps, station.dM1 - 1);
        assert.ok(Math.abs(a - b) < 0.02, `station at ${station.dM.toFixed(0)} m: ${a} vs ${b}`);
    }
    assert.equal(solved.clearance[0].status, 'satisfied');
    // A bridge over the avenue, not an embankment across it (the 3D views build what this says).
    assert.deepEqual(regimesAt(solved.steps, dMs), ['viaduct', 'viaduct']);
    assert.ok(solved.pvis.every((pvi) => pvi.locked === false), 'generated heights are not user locks');

    // The saved nodes re-derive (every edit and reload does this) to the same clearance.
    const rederived = solver.deriveProfileFromPvisWithStations(fixture.terrainPoints, solved.pvis, options);
    for (const clearance of clearancesAt(rederived.steps, fixture.terrainPoints, dMs)) {
        assert.ok(clearance >= 5, `re-derived clearance ${clearance.toFixed(2)} m`);
    }
    assert.equal(rederived.violations.filter((v) => v.type === 'clearance').length, 0);
    assert.deepEqual(regimesAt(rederived.steps, dMs), ['viaduct', 'viaduct']);
});

test('a re-derived profile that dips under its bridge is reported, not forced', () => {
    const { options } = proposal13();
    const flatPvis = [
        { dM: 0, elevAslM: fixture.terrainPoints[0].elevAslM },
        { dM: fixture.terrainPoints.at(-1).dM, elevAslM: fixture.terrainPoints.at(-1).elevAslM },
    ];
    const derived = solver.deriveProfileFromPvis(fixture.terrainPoints, flatPvis, options);
    const clearance = derived.violations.filter((v) => v.type === 'clearance');
    assert.equal(clearance.length, 1);
    assert.match(clearance[0].message, /Jankomir/);
});

test('a main railway crossed on flat ground is passed with 8 m rail-to-rail', () => {
    const terrain = flat(1000);
    const requirement = {
        id: 'crossing-1', dMs: [500], mode: 'over-or-under', label: 'križanje s Pruga',
        over: { minM: 8, targetM: 9 }, under: { maxM: -8, targetM: -9 },
    };
    const solved = solver.solveGradeProfile(terrain, { maxGradePct: 4, clearanceRequirements: [requirement] });
    const [clearance] = clearancesAt(solved.steps, terrain, [500]);
    assert.ok(Math.abs(clearance) >= 8, `clearance ${clearance}`);
    assert.deepEqual(regimesAt(solved.steps, [500]), [clearance > 0 ? 'viaduct' : 'tunnel']);
    assert.equal(solved.violations.length, 0, JSON.stringify(solved.violations));
});

test('a river is bridged from bank to bank, clear of the water all the way', () => {
    // Banks at 113 m, water at 109 m between 400 and 520 m.
    const terrain = flat(1000).map(({ dM }) => ({ dM, elevAslM: dM > 400 && dM < 520 ? 109 : 113 }));
    const dMs = [400, 420, 440, 460, 480, 500, 520];
    const requirement = { id: 'water-1', kind: 'water', dMs, mode: 'over-or-under', label: 'prijelaz preko vode',
        over: { minM: 5, targetM: 6 }, under: { maxM: -8, targetM: -9 } };
    const solved = solver.solveGradeProfile(terrain, { maxGradePct: 6, clearanceRequirements: [requirement] });
    for (const clearance of clearancesAt(solved.steps, terrain, dMs)) assert.ok(clearance >= 5 - 0.1, `clearance ${clearance}`);
    assert.deepEqual([...new Set(regimesAt(solved.steps, dMs))], ['viaduct']);
    assert.equal(solved.violations.length, 0, JSON.stringify(solved.violations));
});

test('a crossing inside a station that holds the ground is reported as unmet', () => {
    const terrain = flat(1000);
    const requirement = {
        id: 'crossing-1', dMs: [500], mode: 'over', label: 'most preko: A3',
        over: { minM: 5, targetM: 6 }, under: null,
    };
    const solved = solver.solveGradeProfile(terrain, {
        maxGradePct: 6,
        stationSpans: [{ dM0: 440, dM1: 560, elevAslM: 100 }],
        clearanceRequirements: [requirement],
    });
    const violations = solved.violations.filter((v) => v.type === 'clearance');
    assert.equal(violations.length, 1);
    assert.match(violations[0].message, /A3: razmak 0\.0 m/);
    assert.equal(solved.clearance[0].status, 'violation');
});

test('motorway underpasses have full cover in both the solver and the displayed profile', () => {
    const vertical = loadScript('planner-grade/vertical-profile.js', () => tunnel);
    const { requirements } = findClearanceRequirements([[45.8, 15.9], [45.8, 15.913]], {
        chainagesM: [0, 1000],
        roads: [{ properties: { highway: 'motorway' },
            geometry: { type: 'LineString', coordinates: [[15.9065, 45.79], [15.9065, 45.81]] } }],
    });
    const terrain = flat(1000);
    const options = { maxGradePct: 6, clearanceRequirements: requirements };
    const shallow = solver.deriveProfileFromPvis(terrain,
        [{ dM: 0, elevAslM: 93.5 }, { dM: 1000, elevAslM: 93.5 }], options);
    assert.equal(shallow.clearance[0].status, 'violation');
    for (const bump of [0, 4]) {
        const points = terrain.map(p => ({ ...p, elevAslM: 100 + bump * Math.max(0, 1 - Math.abs(p.dM - 500) / 60) }));
        const solved = solver.solveGradeProfile(points, {
            ...options, lockedPvis: [{ dM: 380, elevAslM: 96 }, { dM: 620, elevAslM: 96 }],
        });
        const profile = vertical.buildVerticalProfile(solved, { stepM: 20, geomHash: 'motorway' });
        assert.equal(solved.violations.length, 0);
        assert.equal(solved.clearance[0].status, 'satisfied');
        assert.equal(solved.steps[25].regime, 'tunnel');
        assert.equal(vertical.displayStateAtChainage(profile, 500), 'tunnel');
    }
});

test('a station covering either end of a branch stays level at the inherited height', () => {
    for (const dM of [0, 1000]) {
        const options = {
            maxGradePct: 6, generatedPins: [{ dM, elevAslM: 112 }],
            stationCenters: [{ dM: dM ? 950 : 50, halfSpanM: 50 }],
        };
        const automatic = solver.solveGradeProfileWithStations(flat(1000), options);
        const edited = solver.deriveProfileFromPvisWithStations(flat(1000), [
            { dM: 0, elevAslM: dM ? 100 : 112 }, { dM: 1000, elevAslM: dM ? 112 : 100 },
        ], options);
        for (const result of [automatic, edited]) {
            assert.ok(result.steps.filter(s => Math.abs(s.dM - dM) <= 100).every(s => s.elevAslM === 112));
            assert.ok(result.pvis.every(p => !p.locked));
            assert.equal(result.violations.length, 0);
        }
    }
});

test('a generated pin holds its height but is not saved as a lock', () => {
    const terrain = flat(1000);
    const solved = solver.solveGradeProfile(terrain, { maxGradePct: 6, generatedPins: [{ dM: 0, elevAslM: 112 }] });
    assert.equal(solver.solvedElevationAt(solved.steps, 0), 112);
    assert.equal(solved.pvis[0].elevAslM, 112);
    assert.equal(solved.pvis[0].locked, false);
});
