// What a visitor must be able to rely on: a link or a name cannot run code, a saved proposal opens
// with the walking time it says, nothing replaces work in progress, and saving keeps what was made.
const { test, expect } = require('./fixtures.cjs');
const { drawRoute, openPlanner, placeStation, plannerState, waitForPlanner } = require('./planner-ui.cjs');

const HOSTILE = '<img src=x onerror="window.injected=1">';
const area = lon => ({ type: 'Polygon', coordinates: [[[lon, 45.8], [lon + 0.01, 45.8], [lon + 0.01, 45.81], [lon, 45.8]]] });

function savedProject(id, { walkMinutes = 10, calculatedAt = 10 } = {}) {
  return {
    id, author_name: 'Fixture', metrics_status: 'ready', walk_time_minutes: calculatedAt,
    project_data: {
      version: 15, walkMinutes, lines: [], transferLinks: [],
      tracks: [{ gauge: 'g1000', latlngs: [[45.8, 15.94], [45.8, 15.96]], levels: [0, 0] }],
      stations: [{ trackIndex: 0, latlng: [45.8, 15.95], stationType: 'normal', name: 'Ilica' }],
    },
    computed_data: { stations: [{ catchmentPolygon: area(15.95), population: 1200, jobs: 600 }] },
  };
}

const serveProject = (page, project) => page.route(`**/api/transit/projects/${project.id}`, route => route.fulfill({ json: project }));

test('a crafted 3D link shows its text and runs nothing', async ({ page }) => {
  await openPlanner(page);
  await serveProject(page, savedProject(88));
  await page.goto(`/transit.html?project=88&lang=hr&st3d=planner-cab&line=${encodeURIComponent(HOSTILE)}`);
  await expect(page.locator('.toast-error')).toContainText(HOSTILE, { timeout: 25000 });
  expect(await page.locator('.toast img').count()).toBe(0);
  expect(await page.evaluate(() => window.injected)).toBeUndefined();
});

for (const { walkMinutes, asked } of [{ walkMinutes: 20, asked: [20] }, { walkMinutes: 10, asked: [] }]) {
  test(`a ${walkMinutes}-minute proposal calculated at 10 opens at its own time, unedited`, async ({ page }) => {
    await openPlanner(page);
    const requested = [];
    await page.route('**/api/transit/station-catchment', route => {
      const body = route.request().postDataJSON();
      requested.push(body.walkMinutes ?? body.walk_minutes ?? body.minutes);
      return route.fulfill({ json: { catchmentPolygon: area(15.951), catchmentPopulation: 4800, catchmentJobs: 2400 } });
    });
    await serveProject(page, savedProject(88, { walkMinutes }));
    await page.goto('/transit.html?project=88&lang=hr');
    await waitForPlanner(page);
    const people = asked.length ? 4800 : 1200;
    await expect.poll(() => page.evaluate(() => project.stations[0]?.catchmentPopulation)).toBe(people);
    await expect.poll(() => page.evaluate(() => isCatchmentRecalculating())).toBe(false);
    expect(requested).toEqual(asked);
    expect(await page.evaluate(() => [project.stations[0].walkMinutes, getCurrentWalkMinutes(), projectDirty]))
      .toEqual([walkMinutes, walkMinutes, false]);
  });
}

for (const started of [true, false]) {
  test(`the default project ${started ? 'leaves a started route alone' : 'opens in an untouched planner'}`, async ({ page }) => {
    await openPlanner(page);
    await serveProject(page, savedProject(88));
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route('**/api/transit/leaderboard*', async route => {
      await held;
      await route.fulfill({ json: [{ id: 88, author_name: 'Fixture' }] });
    });
    await page.goto('/transit.html?lang=hr');
    await waitForPlanner(page);
    if (started) await drawRoute(page);
    const answered = page.waitForResponse('**/api/transit/leaderboard*');
    release();
    await answered;
    if (started) {
      // The badge shows the answer was handled; the drawing is still the project on screen.
      await expect.poll(() => page.evaluate(() => leaderboardCount)).toBe(1);
      const state = await plannerState(page);
      expect(state.tracks.map(track => track.nodes)).toEqual([3]);
      expect(await page.evaluate(() => savedProjectId)).toBeNull();
    } else {
      await expect.poll(() => page.evaluate(() => savedProjectId)).toBe(88);
    }
  });
}

test('tracks without a line save, keep their prices and stay unsaved until the server answers', async ({ page }) => {
  await openPlanner(page);
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/api/transit/projects', async route => {
    await held;
    await route.fulfill({ status: 201, json: { id: 91, metrics_status: 'ready' } });
  });
  await drawRoute(page);
  await placeStation(page, 0, 0.4);
  // A price typed into the structures panel while this was a draft.
  await page.evaluate(() => {
    PRICING_API.setPriceMode(true);
    PRICING_API.setObjectCost('draft', 'station|0', 99000000);
  });
  await page.locator('#saveProject').click();
  await page.locator('#authorInput, #saveModal input').first().fill('Proba');
  await page.locator('#saveModal').getByRole('button').last().click();
  await expect.poll(() => page.evaluate(() => projectDirty)).toBe(true);
  release();
  await expect.poll(() => page.evaluate(() => savedProjectId)).toBe(91);
  expect(await page.evaluate(() => [
    projectDirty, PRICING_API.getObjectCosts('project:91')['station|0'], PRICING_API.getObjectCosts('draft'),
  ])).toEqual([false, 99000000, {}]);
  await expect(page.locator('.toast-action-btn')).toHaveText('Pogledaj ljestvicu');
});
