// Headless unit tests for leaderboard formatting, walk-time estimate labels,
// progress percentage calculation and walk-time row overrides.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../web/leaderboard-format.js', import.meta.url), 'utf8');
const sandbox = { window: {}, Date, Number, String, Array, Object, Map, Math };
sandbox.self = sandbox.window;
vm.runInNewContext(source, sandbox, { filename: 'leaderboard-format.js' });
const fmt = sandbox.window.__leaderboardFormat;

test('formatWalkEstimate formats instant, seconds and minutes in EN and HR', () => {
    assert.equal(fmt.formatWalkEstimate(0, 'en'), 'instant');
    assert.equal(fmt.formatWalkEstimate(0, 'hr'), 'odmah');
    assert.equal(fmt.formatWalkEstimate(14.2, 'en'), '~15 s');
    assert.equal(fmt.formatWalkEstimate(59, 'hr'), '~59 s');
    assert.equal(fmt.formatWalkEstimate(60, 'en'), '~1 min');
    assert.equal(fmt.formatWalkEstimate(185, 'hr'), '~3 min');
});

test('walkProgressPercent combines station and project work cleanly', () => {
    assert.equal(fmt.walkProgressPercent({ total_missing_stations: 0, total_projects: 0 }), 0);
    assert.equal(fmt.walkProgressPercent({
        completed_stations: 50,
        total_missing_stations: 100,
        completed_projects: 0,
        total_projects: 100,
    }), 25);
    assert.equal(fmt.walkProgressPercent({
        completed_stations: 100,
        total_missing_stations: 100,
        completed_projects: 100,
        total_projects: 100,
    }), 100);
});

test('applyWalkOverrides replaces population/jobs/ratios and maps zero population to null', () => {
    const base = [
        { id: 1, author_name: 'A', total_cost_eur: 100000, total_population: 50, total_jobs: 20, cost_per_person: 2000, cost_per_job: 5000 },
        { id: 2, author_name: 'B', total_cost_eur: 50000, total_population: 25, total_jobs: 10, cost_per_person: 2000, cost_per_job: 5000 },
    ];
    const overridden = fmt.applyWalkOverrides(base, [
        { id: 1, total_population: 100, total_jobs: 40, cost_per_person: 1000, cost_per_job: 2500 },
        { id: 2, total_population: 0, total_jobs: 0, cost_per_person: null, cost_per_job: null },
    ]);
    assert.equal(overridden[0].total_population, 100);
    assert.equal(overridden[0].cost_per_person, 1000);
    assert.equal(overridden[1].total_population, 0);
    assert.equal(overridden[1].cost_per_person, null);
    assert.equal(overridden[1].cost_per_job, null);
    // Original base rows remain untouched.
    assert.equal(base[0].total_population, 50);
    assert.equal(fmt.applyWalkOverrides(base, null)[0].total_population, 50);

    // Partial snapshots must throw so two walk times are never mixed in one ranking.
    assert.throws(() => fmt.applyWalkOverrides(base, [
        { id: 1, total_population: 100, total_jobs: 40, cost_per_person: 1000, cost_per_job: 2500 },
    ]), /Incomplete walk-time snapshot/);
});
