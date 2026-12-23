// What a visitor must be able to rely on: a link or a name cannot run code, a saved proposal opens
// with the walking time it says, nothing replaces work in progress, and saving keeps what was made.
const { test, expect } = require('./fixtures.cjs');
const { clickMap, drawRoute, openPlanner, placeStation, plannerState, startRoute, waitForPlanner } = require('./planner-ui.cjs');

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

// The planner's budget, limited to this much cash. It counts while the simulation runs.
const limitBudget = (page, cashEur) => page.evaluate(cash => {
  if (!document.getElementById('toggleTimeFlow').checked) document.getElementById('toggleTimeFlow').click();
  // The budget opens empty and earns this much on its first day.
  cityFinance.loadSnapshot({ version: 3, infiniteMoney: false, openingEur: 0, entries: [{ type: 'fares', day: 0, eur: cash }] }, { keepSimulationActive: true });
}, cashEur);
const money = page => page.evaluate(() => {
  const { cashEur, buildSpendEur } = cityFinance.getState();
  return { cashEur: Math.round(cashEur), buildSpendEur: Math.round(buildSpendEur), cost: Math.round(project.tracks.reduce((sum, track) => sum + track.cost, 0)) };
});

test('undoing a route returns its money, and a route too dear stays on the map as a draft', async ({ page }) => {
  await openPlanner(page);
  await limitBudget(page, 900e6);
  await drawRoute(page);
  await expect.poll(async () => (await money(page)).buildSpendEur).toBeGreaterThan(0);
  const built = await money(page);
  expect(built.buildSpendEur).toBe(built.cost);
  // The calendar runs meanwhile, so the cash is only close to what the sum says.
  expect(Math.abs(built.cashEur - (900e6 - built.cost))).toBeLessThan(5e6);
  await page.evaluate(() => undoWork());
  await expect.poll(async () => (await money(page)).buildSpendEur).toBe(0);
  expect(Math.abs((await money(page)).cashEur - 900e6)).toBeLessThan(10e6);

  await limitBudget(page, 1000);
  await startRoute(page);
  await clickMap(page, 0.38, 0.54);
  await clickMap(page, 0.56, 0.5);
  const points = await page.evaluate(() => currentLinePoints.length);
  expect(points).toBeGreaterThan(1);
  await page.evaluate(() => finishCurrentTrack());
  await expect(page.locator('.toast-error', { hasText: 'Nedovoljno sredstava' })).toBeVisible();
  expect(await page.evaluate(() => [currentMode, currentLinePoints.length, project.tracks.length])).toEqual(['drawLine', points, 0]);
  await limitBudget(page, 900e6);
  await page.evaluate(() => finishCurrentTrack());
  await expect.poll(async () => (await plannerState(page)).tracks.length).toBe(1);
});

test('an edit the budget cannot pay for is undone, and a reset leaves what is built paid for', async ({ page }) => {
  await openPlanner(page);
  await limitBudget(page, 900e6);
  await drawRoute(page);
  await expect.poll(() => page.evaluate(() => project.tracks.every(track => trackHasFreshAslProfile(track)))).toBe(true);
  const built = await money(page);

  await limitBudget(page, 1000);
  // Dragging the last node far away makes the route much longer; the drop is what counts.
  const lengths = await page.evaluate(async () => {
    const track = project.tracks[0];
    const before = track.lengthKm;
    const snapshot = captureRouteEditTrackSnapshot(track);
    const end = track.latlngs.length - 1;
    track.latlngs[end] = [track.latlngs[end][0], track.latlngs[end][1] + 0.05];
    afterTrackGeometryChange(track);
    pushRouteEditUndoSnapshot(snapshot, 'test', 'test');
    const edited = track.lengthKm;
    await new Promise(resolve => setTimeout(resolve, 50));
    return { before, edited, after: track.lengthKm };
  });
  expect(lengths.edited).toBeGreaterThan(lengths.before + 1);
  expect(lengths.after).toBeCloseTo(lengths.before, 6);
  await expect(page.locator('.toast-error', { hasText: 'Izmjena je poništena' })).toBeVisible();

  // The route is charged in full again by a fresh budget object, then the reset forgives it.
  await limitBudget(page, 900e6);
  await page.evaluate(() => { buildLedger.setPaid(project.tracks[0], project.tracks[0].cost); updateProjectSummary(); setSidebarOpen(true); setSidebarMode('fund'); });
  expect((await money(page)).buildSpendEur).toBeGreaterThan(built.buildSpendEur / 2);
  await page.locator('[data-fund-action="reset-budget"]').click();
  await page.locator('#confirmModalOk').click();
  await page.evaluate(() => updateProjectSummary());
  const reset = await money(page);
  expect(reset.buildSpendEur).toBe(0);
  expect(Math.abs(reset.cashEur - 20e6)).toBeLessThan(3e6);
});

test('passing time can be saved, but a hidden tab does not skip years', async ({ page }) => {
  await openPlanner(page);
  await limitBudget(page, 900e6);
  await drawRoute(page);
  const days = () => page.evaluate(() => cityFinance.getState().simDaysElapsed);
  const before = await days();
  await page.evaluate(() => { lastAccumulationTimestamp -= 600000; });
  await page.waitForTimeout(1200);
  expect(await days() - before).toBeLessThan(20);

  await page.evaluate(() => { projectDirty = false; savedBudgetDay = cityFinance.getState().simDaysElapsed; saveBtn.disabled = true; });
  expect(await page.evaluate(() => hasUnsavedWork())).toBe(false);
  await page.evaluate(() => advanceGame(40));
  await expect(page.locator('#saveProject')).toBeEnabled();
  expect(await page.evaluate(() => [hasUnsavedWork(), projectDirty])).toEqual([true, false]);
});

test('the replay shows a route only from the day it was built, and lets nothing be edited', async ({ page }) => {
  await openPlanner(page);
  await limitBudget(page, 900e6);
  await page.evaluate(() => { gameCalendar.setPaused(true); advanceGame(100); });
  await drawRoute(page);
  await page.evaluate(() => { advanceGame(100); setSidebarOpen(true); setSidebarMode('fund'); });
  await page.locator('[data-fund-action="replay"]').click();
  await expect(page.locator('#gameReplay')).toBeVisible();
  const at = day => page.evaluate(value => {
    const range = document.querySelector('#gameReplay input');
    range.value = value;
    range.dispatchEvent(new Event('input'));
    return project.tracks[0].layer.getElement().getBoundingClientRect().width > 0;
  }, day);
  expect([await at(50), await at(150)]).toEqual([false, true]);
  expect(await page.evaluate(() => [document.getElementById('controls').inert, isEditingUnlocked()])).toEqual([true, false]);
  await at(50);
  await page.keyboard.press('Escape');
  await expect(page.locator('#gameReplay')).toBeHidden();
  expect(await page.evaluate(() => [document.getElementById('controls').inert, isEditingUnlocked(), project.tracks[0].layer.getElement().getBoundingClientRect().width > 0]))
    .toEqual([false, true, true]);
});

test('a fast calendar hides vehicles, and a changed setting takes the game off the ranking', async ({ page }) => {
  await openPlanner(page);
  await limitBudget(page, 900e6);
  await page.evaluate(() => { setSidebarOpen(true); setSidebarMode('fund'); });
  await expect(page.locator('body')).not.toHaveClass(/are-vehicles-hidden/);
  await page.locator('[data-fund-speed="3"]').click();
  await expect(page.locator('body')).toHaveClass(/are-vehicles-hidden/);
  await expect(page.locator('#toggleGameVehicles')).toBeDisabled();
  await page.locator('[data-fund-speed="0"]').click();
  await expect(page.locator('body')).not.toHaveClass(/are-vehicles-hidden/);
  await expect(page.locator('[data-fund-field="ranked"]')).toBeEmpty();
  await page.locator('.b-fund-params > summary').click();
  await page.locator('[data-param="fareEur"]').press('ArrowRight');
  await expect(page.locator('[data-param-value="fareEur"]')).toHaveText('1,10 EUR');
  await expect(page.locator('[data-fund-field="ranked"]')).toContainText('Izvan ljestvice');
});

test('a saved project opens with everything it was saved with', async ({ page }) => {
  await openPlanner(page);
  await limitBudget(page, 900e6);
  await drawRoute(page);
  await placeStation(page, 0, 0.3);
  await placeStation(page, 0, 0.7);
  await page.evaluate(() => {
    project.stations[1].name = 'Ilica';
    project.stations[1].autoNamed = false;
    cityFinance.takeLoan(10e6);
    markProjectDirty();
    document.getElementById('toggleTimeFlow').click(); // stop the calendar
  });
  await expect.poll(() => page.evaluate(() => project.tracks.every(track => trackHasFreshAslProfile(track)))).toBe(true);
  const read = () => page.evaluate(() => JSON.parse(JSON.stringify(buildCanonicalProjectData())));
  const saved = await read();
  expect(saved.game.built.tracks[0].paidEur).toBeGreaterThan(0);
  expect(saved.stations.map(station => station.autoNamed)).toEqual([true, false]);

  await serveProject(page, { ...savedProject(88), project_data: saved, computed_data: null });
  await page.goto('/transit.html?project=88&lang=hr');
  await waitForPlanner(page);
  await expect.poll(() => page.evaluate(() => String(savedProjectId))).toBe('88');
  await expect.poll(() => page.evaluate(() => projectDirty)).toBe(false);
  expect(await read()).toEqual(saved);
});

test('a walking area the server could not give shows a dash, and can be asked for again', async ({ page }) => {
  await openPlanner(page);
  let failing = true;
  await page.route('**/api/transit/station-catchment', route => (failing
    ? route.fulfill({ status: 500, json: { error: 'down' } })
    : route.fulfill({ json: { catchmentPolygon: area(15.95), catchmentPopulation: 4800, catchmentJobs: 2400 } })));
  await serveProject(page, savedProject(88, { walkMinutes: 20 }));
  await page.goto('/transit.html?project=88&lang=hr');
  await waitForPlanner(page);
  const retry = page.locator('.toast-action-btn', { hasText: 'Pokušaj ponovno' });
  await expect(retry).toBeVisible();
  await page.evaluate(() => selectObject('station', project.stations[0].id, project.stations[0]));
  await expect(page.locator('.sel-pop-value')).toHaveText('—');
  await expect(page.locator('#selectionSheet .ui-spinner')).toHaveCount(0);
  failing = false;
  await retry.click();
  await expect(page.locator('.sel-pop-value')).toHaveText(/4.800/);
});
