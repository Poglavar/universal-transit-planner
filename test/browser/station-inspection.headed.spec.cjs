const { test, expect } = require('./fixtures.cjs');
const { mockPlannerApi, clickRoute, openPlanner, sheet, waitForPlanner } = require('./planner-ui.cjs');

const polygon = { type: 'Polygon', coordinates: [[[15.95, 45.8], [15.96, 45.8], [15.96, 45.81], [15.95, 45.8]]] };
const tracks = [45.8, 45.81].map(lat => ({
  gauge: 'g1000', latlngs: [[lat, 15.94], [lat, 15.96]], levels: [0, 0],
}));

async function openSaved(page, query) {
  await openPlanner(page);
  await page.route('**/api/transit/projects/88', route => route.fulfill({ json: {
    id: 88, author_name: 'Fixture', metrics_status: 'ready',
    project_data: {
      version: 15, walkMinutes: 10, tracks, lines: [], transferLinks: [],
      stations: [{ trackIndex: 0, latlng: [45.8, 15.95], stationType: 'normal' }],
    },
    computed_data: { stations: [{ catchmentPolygon: polygon, population: 1200, jobs: 600 }] },
  } }));
  await page.goto('/transit.html?project=88&lang=hr' + query);
  await waitForPlanner(page);
  await page.waitForFunction(() => project.stations.length === 1);
}

for (const width of [1280, 390]) {
  test('structures link reopens the second profile, to look at first, at ' + width + ' px', async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async url => { window.copiedUrl = url; } },
    }));
    await openSaved(page, '&structures=2');
    const panel = page.locator('#civilObjectsPanel');
    const dock = page.locator('#elevationDock');
    const copy = page.locator('#copyCivilObjectsLink');
    const close = page.locator('#closeCivilObjects');
    const menu = page.locator('#toggleControls.floating');
    await expect(panel).toBeVisible();
    await expect(dock).toBeVisible();
    await expect(menu).toBeHidden(); // the list closes with its own ×
    expect((await copy.boundingBox()).x).toBeLessThan((await close.boundingBox()).x);
    const mid = async button => button.evaluate(el => {
      const { top, height } = el.getBoundingClientRect();
      return top + height / 2;
    });
    expect(await mid(copy)).toBe(await mid(close));
    await copy.click();
    const url = new URL(await page.evaluate(() => window.copiedUrl));
    const { lat, lon, zoom, ...rest } = Object.fromEntries(url.searchParams);
    expect(rest).toEqual({ project: '88', lang: 'hr', structures: '2' });
    const shown = await page.evaluate(() => [map.getCenter().lat, map.getCenter().lng, map.getZoom()]);
    [lat, lon, zoom].forEach((value, i) => expect(Number(value)).toBeCloseTo(shown[i], 1));
    expect(await page.evaluate(() => [currentMode, isEditingUnlocked()])).toEqual(['explore', false]);
    const elevation = page.locator('#showStructuresProfile');
    await expect(elevation).toBeHidden();
    if (width <= 768) {
      // Half the screen each, edge to edge; a tapped row swaps the heights for the map.
      const half = { x: 0, width, height: 422 };
      expect(await panel.boundingBox()).toEqual({ ...half, y: 0 });
      expect(await dock.boundingBox()).toEqual({ ...half, y: 422 });
      await panel.locator('.civil-objects-table-objects tbody tr').first().click();
      await expect(dock).toBeHidden();
      await elevation.click();
      await expect(dock).toBeVisible();
      await expect(elevation).toBeHidden();
    }
    await close.click();
    await expect(panel).toBeHidden();
    // Its × gives back what it covered: the side panel, or the map and the menu button.
    if (width > 768) await expect(page.locator('body')).toHaveClass(/sidebar-open/);
    else await expect(menu).toBeVisible();
    await page.evaluate(() => { openTrackList('structures'); setSidebarOpen(true); }); // one at a time
    await expect(panel).toBeHidden();
    await page.evaluate(() => setSidebarOpen(false));
    await expect(page.locator('#elevationDock')).toBeHidden(); // the list brought it, so it goes with it
    expect(await page.evaluate(() => currentMode)).toBe('explore');
    if (width > 768) {
      // With a track selected and the side panel closed, its rows must not pull the page sideways.
      expect(await page.evaluate(() => {
        setSidebarOpen(false);
        selectObject('track', project.tracks[0].id, project.tracks[0]);
        return [document.documentElement.scrollLeft, document.documentElement.scrollWidth > innerWidth];
      })).toEqual([0, false]);
      await page.evaluate(() => { deselectObject(); setSidebarOpen(true); });
    }
    expect(new URL(page.url()).searchParams.has('structures')).toBe(false);
    await page.goto(url.href);
    await expect(panel).toBeVisible();
    await expect(dock).toBeVisible();
    expect(await page.evaluate(() => elevationDockTargetTrack() === project.tracks[1])).toBe(true);
    await page.locator('.elevation-dock-edit').click();
    expect(await page.evaluate(() => [currentMode, elevationDockTargetTrack() === project.tracks[1]])).toEqual(['edit', true]);
    await expect(page.locator('#elevationDock.is-editable')).toBeVisible();
    if (width > 768) {
      await expect.poll(() => page.evaluate(() => {
        const point = map.latLngToContainerPoint(L.latLngBounds(project.tracks[1].latlngs).getCenter());
        return point.y < document.getElementById('elevationDock').getBoundingClientRect().top;
      })).toBe(true);
    }
  });
}

test('chainage opens like the structures: beside the heights, with a link of its own', async ({ page }) => {
  await openSaved(page, '&chainage=2');
  const panel = page.locator('#civilObjectsPanel');
  const rows = panel.locator('.lcd-row');
  await expect(rows.first()).toBeVisible();
  await expect(page.locator('#civilObjectsTitle')).toHaveText('Stacionaža');
  await expect(page.locator('#elevationDock')).toBeVisible();
  expect(await page.evaluate(() => [currentMode, elevationDockTargetTrack() === project.tracks[1]])).toEqual(['explore', true]);
  await rows.first().click();
  await expect(page.locator('.civil-objects-locate-flash')).toHaveCount(1);
  await page.locator('#closeCivilObjects').click();
  await expect(panel).toBeHidden();
  await expect(page.locator('#elevationDock')).toBeHidden();
  expect(new URL(page.url()).searchParams.has('chainage')).toBe(false);
  await page.locator('[data-track-tool=structures]').first().click();
  await expect(page.locator('#civilObjectsTitle')).toHaveText('Objekti na mreži');
  await expect(rows).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get('structures')).toBe('1');
});

test('until the side panel is put together only a spinner stands in it, and on a phone the map is free', async ({ page }) => {
  await mockPlannerApi(page);
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/planner-sidebar.js*', async route => { await held; await route.continue(); });
  await page.goto('/transit.html?new=1&lang=hr', { waitUntil: 'commit' });
  await page.waitForFunction(() => typeof renderTrackLevelLegend === 'function');
  await expect(page.locator('#controls')).toBeVisible();
  await expect(page.locator('.controls-wait')).toBeVisible();
  expect(await page.evaluate(() => [...document.querySelectorAll('#controls *, #trackLevelLegend')]
    .filter(part => part.checkVisibility({ visibilityProperty: true })).map(part => part.className))).toEqual(['ui-spinner ui-spinner--lg controls-wait']);
  await page.setViewportSize({ width: 375, height: 740 });
  await expect(page.locator('#controls')).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 800 });
  release();
  await expect(page.locator('#tabDraw')).toBeVisible();
  await expect(page.locator('.controls-wait')).toHaveCount(0);
  await expect(page.locator('#controls')).not.toHaveAttribute('aria-busy');
});

test('legend lives in Map symbols accordion and switches Structure, Grade, and flip direction', async ({ page }) => {
  await openPlanner(page);
  const group = page.locator('#group-symbols');
  const legend = group.locator('#trackLevelLegend');
  const key = legend.locator('#trackLevelKey');
  await expect(legend).toHaveCount(1);
  await expect(page.locator('#map #trackLevelLegend')).toHaveCount(0);
  await expect(page.locator('.leaflet-control-scale')).toBeVisible();
  await group.locator('summary').click();
  await expect(key).toBeVisible();
  await expect(legend.locator('[data-mode=structure]')).toHaveAttribute('aria-pressed', 'true');
  await legend.locator('[data-mode=grade]').click();
  await expect(legend.locator('[data-mode=grade]')).toHaveAttribute('aria-pressed', 'true');
  await expect(key).toContainText('Uspon');
  await key.locator('[data-flip]').click();
  await expect(key).toContainText('Prema km');
  await group.locator('summary').click();
  await expect(key).toBeHidden();
});

test('Map symbols switches the tracks and the station numbers, both on at first, and P plays and pauses the clock', async ({ page }) => {
  await openSaved(page, '');
  const strokes = () => page.evaluate(() => [...new Set(
    [...document.querySelectorAll('.project-track-line')].map(el => getComputedStyle(el).visibility),
  )]);
  const group = page.locator('#group-symbols');
  await group.locator('summary').click();
  await expect(group.locator('#toggleTrackLines')).toBeChecked();
  await expect(group.locator('#toggleDemandLabels')).toBeChecked();
  expect(await strokes()).toEqual(['visible']);

  await group.locator('label[for="toggleTrackLines"]').click();
  await expect.poll(strokes).toEqual(['hidden']);
  // The choice outlives a reload, and a hidden track can still be selected.
  await page.reload();
  await waitForPlanner(page);
  await expect.poll(strokes).toEqual(['hidden']);
  await clickRoute(page, 0, 0.25);
  await expect(sheet(page)).toBeVisible();
  await group.locator('summary').click();
  await group.locator('label[for="toggleTrackLines"]').click();
  await expect.poll(strokes).toEqual(['visible']);

  // The switch still has the keyboard: P works all the same.
  const paused = () => page.evaluate(() => window.simClock.isPaused());
  const before = await paused();
  await page.keyboard.press('p');
  expect(await paused()).toBe(!before);
  await page.keyboard.press('P');
  expect(await paused()).toBe(before);
  // A letter typed into a field is only a letter.
  await page.evaluate(() => { const field = document.createElement('input'); field.id = 'typed'; document.body.append(field); field.focus(); });
  await page.keyboard.press('p');
  expect(await paused()).toBe(before);
});

test('map keeps only the basemap credit beside the scale; the gear panel lists version and every source', async ({ page }) => {
  await openPlanner(page);
  const credit = page.locator('.leaflet-control-attribution');
  await expect(credit).toHaveText('© OpenStreetMap');
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const [scale, text] = await Promise.all([page.locator('.leaflet-control-scale').boundingBox(), credit.boundingBox()]);
    expect(scale.x).toBeGreaterThanOrEqual(12);
    expect(text.x).toBeGreaterThan(scale.x + scale.width);
    expect(text.x + text.width).toBeLessThanOrEqual(width);
  }
  await page.locator('#openSettingsPanel').click();
  const about = page.locator('#settingsAbout');
  await expect(about.locator('.b-settings-value')).toHaveText(/^\d+\.\d+\.\d+ · .*20\d\d/);
  await expect(about).toContainText('OpenStreetMap');
  await expect(about).toContainText('Državna geodetska uprava');
  await expect(about).toContainText('Leaflet');
});

test('Croatian station details fetch parcels on inspection and change units locally', async ({ page }) => {
  let calls = 0;
  page.on('request', request => {
    if (request.url().endsWith('/transit/station-parcels')) calls++;
  });
  await openSaved(page, '&structures=99');
  await page.route('**/api/transit/station-parcels', route => {
    expect(route.request().postDataJSON().polygon).toEqual(polygon);
    const total = { count: 15, areaM2: 4589 };
    return route.fulfill({ json: {
      all: total, upToFive: total, upToThree: total, sole: total, individuals: total,
      public: { count: 0, areaM2: 0 }, companies: { count: 0, areaM2: 0 },
      distinctOwners: 12, estimated: false, covered: 15,
    } });
  });
  await expect(page.locator('#civilObjectsPanel')).toBeHidden();
  expect(calls).toBe(0);
  await page.evaluate(() => {
    messages.show('Pritisni K', { kind: 'cab' });
    project.stations[0].markerLayer.getElement().click();
  });
  await expect(page.locator('.toast[data-kind="cab"]')).toHaveCount(0);
  const sheet = page.locator('#selectionSheet');
  await expect(sheet).toContainText('Trasa 1 (1000 mm, površina)');
  await expect(sheet).toContainText('5,0 mil. EUR');
  await expect(sheet).not.toContainText(/Stations|Track 1|Metre gauge|surface/);
  await expect(sheet.locator('.popup-minimize')).toHaveCount(0);
  await expect(sheet.locator('.sel-walk-picker')).toHaveCount(0);
  // Clicking the walking time in the station dialog opens the sidebar's Catchment section and highlights it.
  await page.locator('#toggleControls').click();
  await expect(page.locator('#controls')).toHaveClass(/collapsed/);
  await sheet.locator('.sel-walk-link').click();
  await expect(page.locator('#controls')).not.toHaveClass(/collapsed/);
  await expect(page.locator('#group-doseg')).toHaveJSProperty('open', true);
  await expect(page.locator('#catchmentControls')).toHaveClass(/b-setting-highlight/);
  // Sidebar starts full height, has no "Sakrij obje"/"Prikaži obje", and the play button starts and stops time.
  const controlsHeight = (await page.locator('#controls').boundingBox()).height;
  expect(controlsHeight).toBeGreaterThanOrEqual(750);
  await expect(page.locator('#bothNetworks')).toHaveCount(0);
  for (const paused of [true, false]) {
    await page.evaluate(() => document.getElementById('toggleSimPlayPause').click());
    expect(await page.evaluate(() => simClock.isPaused())).toBe(paused);
  }
  const parcels = sheet.locator('.sel-station-parcels');
  await expect(parcels).toContainText('Suvlasnika12');
  await expect(parcels).toContainText('Ukupno parcela15');
  await parcels.getByRole('button', { name: 'Površina' }).click();
  await expect(parcels).toContainText('4.589 m²');
  await expect(parcels).toContainText('Suvlasnika12');
  await parcels.getByRole('button', { name: 'Broj' }).click();
  await expect(parcels).not.toContainText('m²');
  const stats = sheet.locator('details.sel-catchment-group:last-child');
  await expect(stats).toHaveJSProperty('open', true);
  expect((await sheet.locator('.sel-revenue').boundingBox()).y).toBeLessThan((await stats.boundingBox()).y);
  expect(await parcels.locator('[aria-pressed=true]').evaluate(button => {
    const center = el => el.getBoundingClientRect().y + el.getBoundingClientRect().height / 2;
    return center(button) - center(button.parentElement);
  })).toBe(0);
  await expect(sheet).not.toContainText('Poznato vlasništvo');
  await stats.locator('summary').click();
  await expect(parcels).toBeHidden();
  await stats.locator('summary').click();
  await expect(parcels).toBeVisible();
  expect(calls).toBe(1);
  await page.locator('#openSettingsPanel').click();
  await page.locator('#openInfoModal').click();
  await expect(page.locator('#parcelHelp')).toContainText('Poznato vlasništvo za 15 / 15 parcela.');
  await expect(page.locator('#parcelHelp')).toContainText('Kako se računaju parcele');
  await page.locator('#closeInfoModal').click();
  // Closing the station dialog hides it; the floating top revenue HUD has been removed (earnings live in Fund).
  await sheet.locator('.popup-close').click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('#revenueHud')).toHaveCount(0);
});

test('shared prices reopen without changing the saved project or local prices', async ({ page }) => {
  test.slow();
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async url => { window.copiedUrl = url; } },
  }));
  await openSaved(page, '&structures=1');
  // Local prices follow a station's index. Shared links retain track and chainage.
  const station = page.locator('.civil-objects-cost[data-key="station|0"], .civil-objects-cost[data-key*="|station|"]').first();
  await expect(station).toHaveAttribute('data-key', 'station|0');
  const surface = page.locator('.civil-objects-cost[data-key="1|at-grade"]');
  const edit = async (target, price) => {
    await target.click();
    const input = page.locator('.civil-objects-cost-input');
    await input.fill(price);
    await input.press('Enter');
  };
  await edit(station, '7.5');
  await edit(surface, '12');
  await expect(page.locator('#copyCivilObjectsLink')).toHaveAttribute('aria-disabled', 'false');
  await page.locator('#copyCivilObjectsLink').click();
  const url = await page.evaluate(() => window.copiedUrl);
  expect(url).toContain('%7Cstation%7C');
  expect(url).toContain('1%7Cat-grade=12000000');
  const expected = await page.locator('#sumCost').textContent();
  await edit(station, '9');
  await page.goto(url);
  await expect(station).toHaveAttribute('data-cost', '7500000');
  await expect(surface).toHaveAttribute('data-cost', '12000000');
  const key = await station.getAttribute('data-key');
  expect(key).toMatch(/^1\|station\|\d+$/);
  expect(new URLSearchParams(new URL(url).hash.slice(1)).get(key)).toBe('7500000');
  await page.reload();
  await expect(station).toBeVisible();
  expect(await page.evaluate(() => sharedPrices.overrides)).toEqual({ [key]: 7500000, '1|at-grade': 12000000 });
  await expect(station).toHaveAttribute('data-key', key);
  await expect(station).toHaveAttribute('data-cost', '7500000');
  await expect(page.locator('#elevationDock')).toBeVisible();
  expect(await page.evaluate(() => project.stations[0].cost)).toBe(7500000);
  await expect(page.locator('#sumCost')).toHaveText(expected);
  await edit(station, '8');
  expect(page.url()).toContain('=8000000');
  await page.locator('#closeCivilObjects').click();
  expect(new URL(page.url()).hash).toBe('');
  await page.goto('/transit.html?project=88&lang=hr&structures=1');
  await expect(station).toHaveAttribute('data-key', 'station|0');
  await expect(station).toHaveAttribute('data-cost', '9000000');
});

test.describe('phone controls', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('phone controls have touch targets and unlock Edit mode via ephemeral track pill without an edit bar', async ({ page }) => {
    await openPlanner(page);
    const menu = page.locator('#toggleControls');
    if (await menu.getAttribute('aria-expanded') === 'false') await menu.tap();
    // Collapse the sidebar to check map touch targets.
    if (await menu.getAttribute('aria-expanded') === 'true') await menu.tap();
    await page.locator('#simPanelToggle').tap();
    for (const selector of ['#simPanelToggle', '#closeSimPanel', '#toggleSimPlayPause', '#simSpeedDown', '#simSpeedUp', '#toggleControls']) {
      const box = await page.locator(selector).boundingBox();
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    await expect(page.locator('#mapActionPanel')).toHaveCount(0);
    await expect(page.locator('#toggleMapActions')).toHaveCount(0);
    expect(await page.evaluate(() => isEditingUnlocked())).toBe(true);
    await openSaved(page, '');
    if (await menu.getAttribute('aria-expanded') === 'true') await menu.tap();
    expect(await page.evaluate(() => isEditingUnlocked())).toBe(false);
    // Tap the saved track to show the ephemeral edit pill and unlock editing.
    const trackPt = await page.evaluate(() => {
      const rect = map.getContainer().getBoundingClientRect();
      const pt = map.latLngToContainerPoint(project.tracks[0].latlngs[0]);
      return { x: rect.left + pt.x, y: rect.top + pt.y };
    });
    await page.mouse.click(trackPt.x, trackPt.y);
    const unlockBtn = page.locator('.map-ctx-btn[data-ctx-action="unlock-edit"]');
    await expect(unlockBtn).toBeVisible();
    await unlockBtn.tap();
    expect(await page.evaluate(() => isEditingUnlocked())).toBe(true);
    // The track's card starts at the top of the screen, and closes with its own ×.
    await expect(menu).toBeHidden();
    expect((await page.locator('#selectionSheet').boundingBox()).y).toBe(0);
    await page.locator('#selectionSheet .popup-close').tap();
    if (await menu.getAttribute('aria-expanded') === 'false') await menu.tap();
    await expect(page.locator('.sidebar-tab').first()).toBeVisible();
    await page.locator('.sidebar-tab').first().scrollIntoViewIfNeeded();
    expect((await menu.boundingBox()).y).toBe(10);
    await expect(page.locator('[data-del-track-id]').first().locator('svg')).toBeVisible();
    for (const tab of await page.locator('.sidebar-tab').all()) {
      expect((await tab.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
  });
});
