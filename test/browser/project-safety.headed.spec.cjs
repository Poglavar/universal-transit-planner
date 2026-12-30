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

// A game with a city budget, with this much cash left. What is drawn in it is only planned until it is built.
const limitBudget = (page, cashEur) => page.evaluate(async cash => {
  await loadCityDemand();
  // The budget opens empty and earns this much on its first day.
  cityFinance.loadSnapshot({ version: 3, infiniteMoney: false, openingEur: 0, entries: [{ type: 'fares', day: 0, eur: cash }] });
}, cashEur);
const buildAll = page => page.evaluate(() => buildSection(sectionOf([], project.tracks)));
const money = page => page.evaluate(() => {
  const { cashEur, buildSpendEur } = cityFinance.getState();
  return { cashEur: Math.round(cashEur), buildSpendEur: Math.round(buildSpendEur), cost: Math.round(project.tracks.reduce((sum, track) => sum + track.cost, 0)) };
});

test('in a game a drawn route is only a plan, and costs money when its section is built', async ({ page }) => {
  await openPlanner(page);
  await limitBudget(page, 1000);
  await drawRoute(page);
  await expect.poll(() => page.evaluate(() => project.tracks.length && project.tracks.every(track => trackHasFreshAslProfile(track)))).toBe(true);
  const isPlanned = () => page.evaluate(() => project.tracks[0].layer.getElement().classList.contains('is-planned'));
  expect([(await money(page)).buildSpendEur, await isPlanned()]).toEqual([0, true]);
  expect(await buildAll(page)).toBe(false);
  await expect(page.locator('.toast-error', { hasText: 'Nedovoljno sredstava' })).toBeVisible();

  await limitBudget(page, 900e6);
  expect(await buildAll(page)).toBe(true);
  const built = await money(page);
  expect([built.buildSpendEur, await isPlanned()]).toEqual([built.cost, false]);
  expect(built.cashEur).toBe(900e6 - built.cost);
  // What is paid for is not undone.
  await page.evaluate(() => undoWork());
  expect(await money(page)).toEqual(built);
});

test('a section is priced while drawing, and built station by station in a game', async ({ page }) => {
  await openPlanner(page);
  await drawRoute(page);
  for (const at of [0.2, 0.4, 0.8]) await placeStation(page, 0, at);
  await expect.poll(() => page.evaluate(() => project.tracks.every(track => trackHasFreshAslProfile(track)))).toBe(true);
  const clickStation = async index => {
    const spot = await page.evaluate(at => {
      const { x, y } = map.latLngToContainerPoint(project.stations[at].latlng), box = map.getContainer().getBoundingClientRect();
      return { x: x + box.left, y: y + box.top };
    }, index);
    await page.mouse.click(spot.x, spot.y);
  };
  const card = page.locator('#sectionCard');
  await page.evaluate(() => { setSidebarOpen(true); setSidebarMode('draw'); });
  await page.locator('#openSectionPicker').click();
  await page.evaluate(() => setSidebarOpen(false));
  await clickStation(0);
  await clickStation(1);
  await expect(card.locator('[data-section="figures"]')).toContainText('Stanica: 2');
  await expect(card.locator('[data-section="build"]')).toBeHidden();
  expect(await page.evaluate(() => project.tracks.length)).toBe(1);
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();

  await page.evaluate(() => startBudget());
  await limitBudget(page, 900e6);
  await page.evaluate(() => sectionPicker.open());
  await clickStation(0);
  await clickStation(1);
  const before = await money(page);
  const quote = await page.evaluate(() => sectionQuote(sectionOf(project.stations.slice(0, 2))).totalEur);
  await card.locator('[data-section="build"]').click();
  const after = await money(page);
  // Cutting the route leaves its heights, and so its price, as they were.
  expect(Math.abs(before.cashEur - after.cashEur - quote)).toBeLessThan(5000);
  expect(await page.evaluate(() => [project.stations.map(isOrdered), project.tracks.map(isOrdered)]))
    .toEqual([[true, true, false], [false, true, false]]);
  await page.waitForTimeout(1500);
  expect(Math.abs((await money(page)).buildSpendEur - after.buildSpendEur)).toBeLessThan(5000);
});

// Two stations on one route, and a line with one train, which starts at its depot, the first of them.
async function openWithTrain(page) {
  await openPlanner(page);
  const saved = savedProject(88);
  const stop = (lon, name) => ({ trackIndex: 0, lineIndex: 0, latlng: [45.8, lon], stationType: 'normal', name });
  Object.assign(saved.project_data, {
    stations: [stop(15.945, 'Ilica'), stop(15.955, 'Vukovarska')],
    lines: [{ stationIndices: [0, 1], depotStationIndex: 0, trainCount: 1 }],
  });
  await serveProject(page, saved);
  await page.goto('/transit.html?project=88&lang=hr&lat=45.793&lon=15.95&zoom=15');
  await waitForPlanner(page);
  await expect.poll(() => page.evaluate(() => project.lines[0]?.trains?.length)).toBe(1);
}

test('a train standing at a station is in nobody\'s way while a section is chosen or the route is worked on', async ({ page }) => {
  await openWithTrain(page);
  const spot = await page.evaluate(() => {
    simClock.setPaused(true);
    setSidebarOpen(false);
    project.lines[0].trains[0].distanceMeters = 0;
    const { x, y } = map.latLngToContainerPoint(project.stations[0].latlng), box = map.getContainer().getBoundingClientRect();
    return { x: x + box.left, y: y + box.top };
  });
  const isTrain = () => page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y).closest('.train-marker')), spot);
  expect(await isTrain()).toBe(true);

  await page.evaluate(() => sectionPicker.open());
  await page.mouse.click(spot.x, spot.y);
  await expect(page.locator('#sectionCard [data-section="figures"]')).toContainText('1 stanica');
  await page.evaluate(() => sectionPicker.close());
  for (const mode of ['drawLine', 'placeStation', 'edit']) {
    await page.evaluate(next => setMode(next), mode);
    expect(await isTrain(), mode).toBe(false);
  }
  // Otherwise it is the train that is clicked.
  await page.evaluate(() => setMode('explore'));
  await page.mouse.click(spot.x, spot.y);
  expect(await page.evaluate(() => selectedObject?.type)).toBe('train');
});

test('a section takes time to build, shows how far it is, and pauses the game when it opens', async ({ page }) => {
  await openPlanner(page);
  await limitBudget(page, 900e6);
  await drawRoute(page);
  await placeStation(page, 0, 0.3);
  await placeStation(page, 0, 0.7);
  await expect.poll(() => page.evaluate(() => project.tracks.every(track => trackHasFreshAslProfile(track)))).toBe(true);
  expect(await buildAll(page)).toBe(true);
  const days = await page.evaluate(() => buildLedger.dayOf(project.tracks[0]));
  expect(days).toBeGreaterThan(300);
  const open = () => page.evaluate(() => [...project.tracks, ...project.stations].every(isBuilt));
  const look = () => page.evaluate(() => project.tracks[0].layer.getElement().classList.contains('is-in-works'));
  expect([await open(), await look()]).toEqual([false, true]);

  await page.evaluate(() => { setSidebarOpen(true); setSidebarMode('play'); simClock.playYears(); simClock.setPaused(false); });
  await page.evaluate(half => advanceGame(half), days / 2);
  await expect(page.locator('.works-badge')).toHaveText(/5\d %/);
  expect(await page.locator('.b-works-list progress').evaluate(bar => bar.value)).toBeGreaterThanOrEqual(49);
  await page.evaluate(() => selectObject('station', project.stations[0].id, project.stations[0]));
  await expect(page.locator('#selectionSheet [data-works-status]')).toContainText('otvara se');
  expect(await open()).toBe(false);

  await page.evaluate(half => advanceGame(half), days / 2 + 1);
  const dialog = page.locator('#openingDialog');
  await expect(dialog).toBeVisible();
  expect([await open(), await look(), await page.evaluate(() => simClock.isPaused())]).toEqual([true, false, true]);
  await expect(page.locator('.works-badge')).toHaveCount(0);
  await expect(page.locator('#selectionSheet [data-works-status]')).toHaveCount(0);
  await dialog.locator('[data-opening="pause"]').uncheck();
  await dialog.locator('[data-opening="close"]').click();
  // The dialog says it closed a moment after it has.
  await expect.poll(() => page.evaluate(() => simClock.isPaused())).toBe(false);
  await expect(page.locator('#togglePauseOnOpening')).not.toBeChecked();

  // The next opening is only a message. In the Play tab too a click on the track is for the track, not the land under it.
  await page.evaluate(() => { simClock.setPaused(true); deselectObject(); setSidebarOpen(false); });
  await placeStation(page, 0, 0.15);
  expect(await buildAll(page)).toBe(true);
  await page.evaluate(() => advanceGame(1500));
  await expect(page.locator('.toast', { hasText: 'Otvoreno' }).last()).toBeVisible();
  await expect(dialog).toBeHidden();
});

test('trains run from the start; stopped, they are left alone until something moves them', async ({ page }) => {
  await openWithTrain(page);
  const place = () => page.evaluate(() => project.lines[0].trains[0].distanceMeters);
  expect(await page.evaluate(() => simClock.isPaused())).toBe(false);
  await page.evaluate(() => simClock.setSpeed(3));
  const before = await place();
  await expect.poll(place).not.toBe(before);

  await page.evaluate(() => simClock.setPaused(true));
  await page.waitForTimeout(100);
  const writes = await page.evaluate(async () => {
    let count = 0;
    const seen = new MutationObserver(records => { count += records.length; });
    seen.observe(project.lines[0].trains[0].marker.getElement(), { attributes: true, childList: true, subtree: true });
    await new Promise(resolve => setTimeout(resolve, 1000));
    seen.disconnect();
    return count;
  });
  expect(writes).toBeLessThan(30);
  const shown = () => page.evaluate(() => Number(project.lines[0].trains[0].marker.getElement().dataset.trainDistance));
  await page.evaluate(() => { project.lines[0].trains[0].distanceMeters = 123; });
  await expect.poll(shown).toBeCloseTo(123, 0);
});

test('for someone who asked for less motion time waits for play', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openPlanner(page);
  expect(await page.evaluate(() => simClock.isPaused())).toBe(true);
});

test('the first train of a line counts from the day its section opened, however late a fast calendar notices', async ({ page }) => {
  await openPlanner(page);
  await page.evaluate(() => startBudget());
  await limitBudget(page, 900e6);
  await drawRoute(page);
  await placeStation(page, 0, 0, 'depot');
  await placeStation(page, 0, 0.3);
  await placeStation(page, 0, 0.7);
  await expect.poll(() => page.evaluate(() => project.tracks.every(track => trackHasFreshAslProfile(track)))).toBe(true);
  await page.evaluate(() => {
    startLineBuildingMode(project.stations.find(station => station.stationType === 'depot'));
    for (const station of project.stations.filter(({ stationType }) => stationType !== 'depot')) addStationToLineBuilding(station.id, [station.trackId]);
    finishLineBuilding();
  });
  expect(await page.evaluate(() => project.lines.map(line => line.trains.length))).toEqual([0]);
  expect(await buildAll(page)).toBe(true);
  const opens = await page.evaluate(() => buildLedger.dayOf(project.stations.at(-1)));
  await page.evaluate(late => advanceGame(late), opens + 200);
  expect(await page.evaluate(() => project.lines.map(line => lineFleet(line).trainDays))).toEqual([[opens]]);
});

test('an edit the budget cannot pay for is undone, and starting over makes everything a plan again', async ({ page }) => {
  await openPlanner(page);
  await limitBudget(page, 900e6);
  await drawRoute(page);
  await expect.poll(() => page.evaluate(() => project.tracks.every(track => trackHasFreshAslProfile(track)))).toBe(true);
  expect(await buildAll(page)).toBe(true);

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

  await page.evaluate(() => { setSidebarOpen(true); setSidebarMode('play'); });
  await page.locator('.b-fund-footer-actions [data-fund-action="start-budget"]').click();
  await page.locator('#confirmModalOk').click();
  await expect.poll(async () => (await money(page)).buildSpendEur).toBe(0);
  expect((await money(page)).cashEur).toBe(20e6);
  expect(await page.evaluate(() => hasPlannedParts())).toBe(true);
});

test('passing time can be saved, but a hidden tab does not skip years', async ({ page }) => {
  await openPlanner(page);
  await limitBudget(page, 900e6);
  await drawRoute(page);
  const days = () => page.evaluate(() => cityFinance.getState().simDaysElapsed);
  await page.evaluate(() => { simClock.playYears(); simClock.setPaused(false); });
  const before = await days();
  await page.evaluate(() => { lastAccumulationTimestamp -= 600000; });
  await page.waitForTimeout(1200);
  expect(await days() - before).toBeLessThan(20);
  await page.evaluate(() => simClock.setPaused(true));

  await page.evaluate(() => { projectDirty = false; savedBudgetDay = cityFinance.getState().simDaysElapsed; saveBtn.disabled = true; });
  expect(await page.evaluate(() => hasUnsavedWork())).toBe(false);
  await page.evaluate(() => advanceGame(40));
  await expect(page.locator('#saveProject')).toBeEnabled();
  expect(await page.evaluate(() => [hasUnsavedWork(), projectDirty])).toEqual([true, false]);
});

test('the replay shows a route only from the day it was built, and lets nothing be edited', async ({ page }) => {
  await openPlanner(page);
  await limitBudget(page, 900e6);
  await page.evaluate(() => advanceGame(100));
  await drawRoute(page);
  expect(await buildAll(page)).toBe(true);
  await page.evaluate(() => { advanceGame(100); setSidebarOpen(true); setSidebarMode('play'); });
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
  await page.evaluate(() => { setSidebarOpen(true); setSidebarMode('play'); });
  await expect(page.locator('body')).not.toHaveClass(/are-vehicles-hidden/);
  await page.locator('[data-fund-action="play-pause"]').click();
  await page.locator('[data-fund-speed]', { hasText: '20 s' }).click();
  await expect(page.locator('body')).toHaveClass(/are-vehicles-hidden/);
  await expect(page.locator('#toggleGameVehicles')).toBeDisabled();
  await page.locator('[data-fund-speed]', { hasText: '3 min' }).click();
  await expect(page.locator('body')).not.toHaveClass(/are-vehicles-hidden/);
  await expect(page.locator('[data-fund-field="ranked"]')).toBeEmpty();
  await page.locator('.b-fund-params > summary').click();
  await page.locator('[data-param="fareEur"]').press('ArrowRight');
  await expect(page.locator('[data-param-value="fareEur"]')).toHaveText('0,30 EUR');
  await expect(page.locator('[data-fund-field="ranked"]')).toContainText('Izvan ljestvice');
});

test('a saved project opens with everything it was saved with', async ({ page }) => {
  await openPlanner(page);
  await limitBudget(page, 900e6);
  await drawRoute(page);
  await placeStation(page, 0, 0.3);
  await placeStation(page, 0, 0.4);
  await placeStation(page, 0, 0.8);
  await expect.poll(() => page.evaluate(() => project.tracks.every(track => trackHasFreshAslProfile(track)))).toBe(true);
  // One section is built, the rest stays a plan.
  expect(await page.evaluate(() => buildSection(sectionOf(project.stations.slice(0, 2))))).toBe(true);
  await page.evaluate(() => {
    project.stations[1].name = 'Ilica';
    project.stations[1].autoNamed = false;
    cityFinance.takeLoan(10e6);
    markProjectDirty();
  });
  await expect.poll(() => page.evaluate(() => project.tracks.every(track => trackHasFreshAslProfile(track)))).toBe(true);
  const read = () => page.evaluate(() => JSON.parse(JSON.stringify(buildCanonicalProjectData())));
  const saved = await read();
  expect(saved.game.built.tracks.map(built => built && built.paidEur > 0)).toEqual([null, true, null]);
  expect(saved.stations.map(station => station.autoNamed)).toEqual([true, false, true]);

  await serveProject(page, { ...savedProject(88), project_data: saved, computed_data: null });
  await page.goto('/transit.html?project=88&lang=hr');
  await waitForPlanner(page);
  await expect.poll(() => page.evaluate(() => String(savedProjectId))).toBe('88');
  await expect.poll(() => page.evaluate(() => projectDirty)).toBe(false);
  expect(await read()).toEqual(saved);
  expect(await page.evaluate(() => project.tracks.map(track => track.layer.getElement().classList.contains('is-planned')))).toEqual([true, false, true]);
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

  // The other way on: do without walking areas.
  failing = true;
  await page.evaluate(() => { deselectObject(); return recalculatePlacedStationsForCurrentWalkTime(); });
  await page.locator('.toast-action-btn', { hasText: 'Postavi doseg na 0 min' }).click();
  await expect.poll(() => page.evaluate(() => [getCurrentWalkMinutes(), project.stations[0].walkMinutes, project.stations[0].catchmentPopulation])).toEqual([0, 0, 0]);
  await expect(page.locator('#walkMinutes')).toHaveValue('0');
});
