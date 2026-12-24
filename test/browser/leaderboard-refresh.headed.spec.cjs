// The timestamp and the displayed totals must always describe the same published ranking.
const { test, expect } = require('./fixtures.cjs');
const { openPlanner } = require('./planner-ui.cjs');

const first = '2026-10-12T08:30:00.000Z';
const second = '2026-10-13T10:45:00.000Z';

async function serveBoard(page, state) {
    await page.route('**/api/transit/leaderboard?*', route => {
        if (state.failed) return route.fulfill({ status: 503, json: {} });
        const updated = state.time === second;
        return route.fulfill({ json: [{
            id: 8, author_name: 'Sample', station_count: 2, total_length_km: 4, total_cost_eur: 420000,
            total_population: updated ? 300 : 200, total_jobs: updated ? 120 : 100,
            cost_per_person: updated ? 1400 : 2100, cost_per_job: updated ? 3500 : 4200,
            upvotes: 1, downvotes: 0, vote_score: 1, created_at: first,
            leaderboard_calculated_at: state.time,
        }] });
    });
    await page.route('**/api/transit/projects/8', route => route.fulfill({ json: { id: 8, project_data: { tracks: [] } } }));
    for (const path of ['funded?*', 'unranked?*', 'reference-projects']) {
        await page.route('**/api/transit/' + path, route => route.fulfill({ json: [] }));
    }
}

test('reopening the ranked dialog updates totals and timestamp together and retains them on failure', async ({ page }) => {
    await openPlanner(page);
    const state = { time: first };
    await serveBoard(page, state);
    const link = page.locator('#leaderboardNavLink');
    const close = page.locator('#closeLeaderboard');
    const frame = page.frameLocator('#leaderboardDialog iframe');
    const time = frame.locator('#boardCalculatedAt');
    const people = frame.locator('.project-row td').nth(7);
    await link.click();
    await expect(time).toBeVisible();
    await expect(time).toContainText('Zadnji izračun');
    await expect(time).toHaveAttribute('datetime', first);
    await expect(people).toHaveText('200');
    const before = await page.evaluate(() => performance.timeOrigin);
    const button = await frame.locator('#openPrices').boundingBox();
    const info = await frame.locator('.board-help').boundingBox();
    expect(info.x >= button.x + button.width || info.y >= button.y + button.height).toBeTruthy();
    await close.click();
    state.time = second;
    await link.click();
    await expect(time).toHaveAttribute('datetime', second);
    await expect(people).toHaveText('300');
    await close.click();
    state.failed = true;
    await link.click();
    await expect(frame.locator('#feedback')).toContainText('prethodni rezultati');
    await expect(time).toHaveAttribute('datetime', second);
    await expect(people).toHaveText('300');
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(before);
});

test('phone leaderboard dates are localized, optional and only shown on the ranked tab', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    const state = {};
    await serveBoard(page, state);
    await page.goto('/leaderboard.html?lang=en');
    const time = page.locator('#boardCalculatedAt');
    await expect(page.locator('.project-row')).toBeVisible();
    await expect(time).toBeHidden();
    state.time = second;
    await page.locator('#tabUnranked').click();
    await page.locator('#tabRanked').click();
    await expect(time).toHaveAttribute('datetime', second);
    await expect(time).toContainText('Last calculated');
    await expect(time).toBeVisible();
    const box = await time.boundingBox();
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    await page.locator('#tabUnranked').click();
    await expect(time).toBeHidden();
});

test('budget projects have their own tab, ranked by reach, with those in debt unranked at the end', async ({ page }) => {
    await serveBoard(page, { time: first });
    const row = (id, author_name, reached, funding, in_debt) => ({ id, author_name, reached, in_debt, created_at: first, station_count: 4,
        total_length_km: '6.10', total_cost_eur: '90000000', total_population: 20000, total_jobs: 4000, detail_path: `/api/transit/projects/${id}`,
        funding: { years: 6, cash_eur: 12000000, debt_eur: 0, land_sales_eur: 11600000, planned_population: 1657, planned_jobs: 494, ...funding } });
    await page.route('**/api/transit/funded?*', route => route.fulfill({ json: [
        row(9, 'Solvent', 26151, {}, false), row(10, 'Indebted', 90000, { cash_eur: -5000000, debt_eur: 30000000, planned_population: 0, planned_jobs: 0 }, true),
    ] }));
    await page.goto('/leaderboard.html?tab=funded&lang=en');
    const rows = page.locator('.project-row');
    await expect(rows).toHaveCount(2);
    await expect(page.locator('#tabFunded')).toContainText('With a budget 2');
    await expect(rows.nth(0)).toContainText('Solvent');
    await expect(rows.nth(0).locator('.rank-badge')).toBeVisible();
    await expect(rows.nth(0)).toContainText('21,657 1,657 from the plan');
    await expect(rows.nth(0)).toContainText('11.6 M');
    await expect(rows.nth(1).locator('.rank-badge')).toHaveCount(0);
    await expect(rows.nth(1)).toContainText('−5.0 M');
    await expect(page.locator('#walkTimeBar')).toBeHidden();
    await page.screenshot({ path: 'test-results/funded-tab.png' });
    await page.setViewportSize({ width: 360, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.locator('#tabRanked').click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('Sample');
});
