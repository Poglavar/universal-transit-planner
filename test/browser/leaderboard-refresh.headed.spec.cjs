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
    for (const path of ['unranked?*', 'reference-projects']) {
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
