// Verifies the leaderboard walk-time slider, live duration estimate, deliberate
// Recalculate trigger, progress polling, ranking update and instant 10-min reset.
const { test, expect } = require('./fixtures.cjs');

const PARCELS_A_10 = {
    distinctOwners: 500, covered: 90, estimated: true,
    all: { count: 100, areaM2: 250000 },
    upToFive: { count: 70, areaM2: 140000 },
    upToThree: { count: 60, areaM2: 120000 },
    sole: { count: 40, areaM2: 80000 },
    individuals: { count: 45, areaM2: 70000 },
    companies: { count: 15, areaM2: 30000 },
    public: { count: 20, areaM2: 60000 },
};
const PARCELS_B_10 = {
    distinctOwners: 900, covered: 180, estimated: false,
    all: { count: 210, areaM2: 540000 },
    upToFive: { count: 150, areaM2: 300000 },
    upToThree: { count: 130, areaM2: 260000 },
    sole: { count: 80, areaM2: 150000 },
    individuals: { count: 95, areaM2: 180000 },
    companies: { count: 35, areaM2: 90000 },
    public: { count: 40, areaM2: 110000 },
};
const PARCELS_B_15 = {
    ...PARCELS_B_10,
    distinctOwners: 1800,
    all: { count: 430, areaM2: 1240000 },
};

const BASE_ROWS = [
    {
        id: 10, author_name: 'Line A', station_count: 3, total_length_km: 2.0, total_cost_eur: 40000000,
        total_population: 20000, total_jobs: 5000, cost_per_person: 2000, cost_per_job: 8000,
        upvotes: 1, downvotes: 0, vote_score: 1, created_at: '2026-10-12T08:30:00.000Z',
        leaderboard_calculated_at: '2026-12-21T10:00:00.000Z',
        parcels: PARCELS_A_10,
    },
    {
        id: 20, author_name: 'Line B', station_count: 4, total_length_km: 3.0, total_cost_eur: 60000000,
        total_population: 24000, total_jobs: 6000, cost_per_person: 2500, cost_per_job: 10000,
        upvotes: 0, downvotes: 0, vote_score: 0, created_at: '2026-10-13T08:30:00.000Z',
        leaderboard_calculated_at: '2026-12-21T10:00:00.000Z',
        parcels: PARCELS_B_10,
    },
];

async function mockBoard(page, state) {
    await page.route('**/api/transit/leaderboard?*', route => route.fulfill({ json: BASE_ROWS }));
    for (const id of [10, 20]) {
        await page.route(`**/api/transit/projects/${id}`, route => route.fulfill({ json: { id, project_data: { tracks: [] } } }));
    }
    for (const path of ['unranked?*', 'reference-projects']) {
        await page.route('**/api/transit/' + path, route => route.fulfill({ json: [] }));
    }
    await page.route('**/api/transit/leaderboard-walk**', async route => {
        const req = route.request();
        if (req.method() === 'POST') {
            const body = req.postDataJSON();
            state.postCalls.push(body.walk_minutes);
            state.phase = 'running';
            state.pollCount = 0;
            return route.fulfill({
                status: 202,
                json: {
                    walk_minutes: body.walk_minutes,
                    status: 'running',
                    cached: false,
                    phase: 'isochrones',
                    estimated_seconds: 185,
                    remaining_seconds: 120,
                    completed_stations: 40,
                    total_missing_stations: 100,
                    total_unique_stations: 100,
                    completed_projects: 0,
                    total_projects: 2,
                    calculated_at: null,
                    rows: null,
                },
            });
        }

        const url = new URL(req.url());
        const walk = Number(url.searchParams.get('walk_minutes'));
        state.getCalls.push(walk);
        if (state.phase === 'running') {
            state.pollCount += 1;
            if (state.pollCount >= 1) {
                state.phase = 'ready';
                return route.fulfill({
                    json: {
                        walk_minutes: walk,
                        status: 'ready',
                        cached: true,
                        estimated_seconds: 0,
                        remaining_seconds: 0,
                        completed_stations: 100,
                        total_missing_stations: 100,
                        total_unique_stations: 100,
                        completed_projects: 2,
                        total_projects: 2,
                        calculated_at: '2026-12-22T03:00:00.000Z',
                        rows: [
                            // At 15 min Line B jumps ahead of Line A and updates its parcel totals too!
                            { id: 10, total_population: 25000, total_jobs: 7000, cost_per_person: 1600, cost_per_job: 5714.29, parcels: PARCELS_A_10 },
                            { id: 20, total_population: 60000, total_jobs: 15000, cost_per_person: 1000, cost_per_job: 4000, parcels: PARCELS_B_15 },
                        ],
                    },
                });
            }
        }
        return route.fulfill({
            json: {
                walk_minutes: walk,
                status: 'idle',
                cached: false,
                estimated_seconds: 185,
                remaining_seconds: 185,
                completed_stations: 0,
                total_missing_stations: 100,
                total_unique_stations: 100,
                completed_projects: 0,
                total_projects: 2,
                calculated_at: null,
                rows: null,
            },
        });
    });
}

test('walk-time slider shows time estimate, recalculates only on click, re-ranks table, and resets to 10 min', async ({ page }) => {
    const state = { phase: 'idle', postCalls: [], getCalls: [], pollCount: 0 };
    await mockBoard(page, state);
    await page.goto('/leaderboard.html?lang=en');

    const slider = page.locator('#walkTimeSlider');
    const value = page.locator('#walkTimeValue');
    const recalc = page.locator('#recalcWalkBtn');
    const reset = page.locator('#resetWalkBtn');
    const firstRowName = page.locator('.project-row .project-link').first();

    await expect(firstRowName).toHaveText('Line A');
    await expect(slider).toHaveValue('10');
    await expect(value).toHaveText('10 min');
    await expect(recalc).toBeHidden();
    await expect(reset).toBeHidden();

    // Sliding to 15 min fetches estimate (~3 min) but does NOT start recalculation.
    await slider.fill('15');
    await expect(value).toHaveText('15 min');
    await expect(recalc).toBeVisible();
    await expect(recalc).toHaveText('Recalculate (~3 min)');
    expect(state.postCalls).toEqual([]);

    // Clicking Recalculate triggers POST, polls to ready, and re-sorts Line B to #1 with updated parcels.
    await recalc.click();
    await expect(firstRowName).toHaveText('Line B', { timeout: 10000 });
    await expect(page.locator('.project-row').first().locator('.parcel-cell').first()).toHaveText('430');
    expect(state.postCalls).toEqual([15]);
    await expect(recalc).toBeHidden();
    await expect(reset).toBeVisible();

    // Toggling Parcels to Area switches parcel columns from counts to hectares.
    await page.locator('#parcelModeArea').click();
    await expect(page.locator('.project-row').first().locator('.parcel-cell').first()).toHaveText('124.0 ha');
    await page.locator('#parcelModeCount').click();
    await expect(page.locator('.project-row').first().locator('.parcel-cell').first()).toHaveText('430');

    // Resetting restores the canonical 10-minute ranking immediately.
    await reset.click();
    await expect(slider).toHaveValue('10');
    await expect(firstRowName).toHaveText('Line A');
    await expect(page.locator('.project-row').first().locator('.parcel-cell').first()).toHaveText('100');
    await expect(reset).toBeHidden();

    // Clicking the Parcels header sorts Line B (210 parcels) ahead of Line A (100 parcels).
    await page.locator('th[data-sort-key="parcels_all"]').click();
    await expect(firstRowName).toHaveText('Line B');

    // Switching away from Ranked hides the walk-time bar cleanly.
    await page.locator('#tabUnranked').click();
    await expect(page.locator('#walkTimeBar')).toBeHidden();
});

test('a recalculation the server has forgotten stops, says so and can be started again', async ({ page }) => {
    const state = { phase: 'idle', postCalls: [], getCalls: [], pollCount: 0 };
    await mockBoard(page, state);
    await page.goto('/leaderboard.html?lang=en');
    const recalc = page.locator('#recalcWalkBtn');
    await page.locator('#walkTimeSlider').fill('15');
    await expect(recalc).toHaveText('Recalculate (~3 min)');
    await recalc.click();
    await expect.poll(() => state.postCalls.length).toBe(1);
    state.phase = 'idle'; // the API restarted
    await expect(page.getByText('The recalculation was interrupted.')).toBeVisible();
    await expect(recalc).toBeEnabled();
    await recalc.click();
    await expect(page.locator('.project-row .project-link').first()).toHaveText('Line B', { timeout: 10000 });
});
