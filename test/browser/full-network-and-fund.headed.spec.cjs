// End-to-end headed Playwright coverage for the full planner workflow:
// tracks, nodes, dragging, extending, stations, depots, lines, line colors,
// adding/removing trains/lines/stations/tracks, legacy rail & tram connections,
// Map symbols (legend, station sizes, 3 vehicle styles), Simulation & Fund
// (Infinite money, parcel sale + map tint, progressive expropriation bars,
// Draft plan UGT deep link), and Settings/Theme.
const { test, expect } = require('./fixtures.cjs');
const {
  openPlanner,
  plannerState,
  clickMap,
  drag,
  routeSpot,
  nodeSpot,
  stationSpot,
} = require('./planner-ui.cjs');

async function finishDraft(page) {
  await expect(page.locator('.draft-finish-btn')).toBeVisible();
  await page.locator('.draft-finish-btn').click();
  await expect.poll(() => page.evaluate(() => currentMode)).toBe('explore');
}

async function confirmDialog(page) {
  await expect(page.locator('#confirmModalOk')).toBeVisible();
  await page.locator('#confirmModalOk').click();
}

async function drawTrackViaBareMap(page, gauge, points) {
  await clickMap(page, points[0][0], points[0][1]);
  const gaugeBtn = page.locator(`.map-ctx-btn[data-ctx-action="start-track-${gauge}"]`);
  await expect(gaugeBtn).toBeVisible();
  await gaugeBtn.click();
  for (let i = 1; i < points.length; i++) {
    await clickMap(page, points[i][0], points[i][1]);
  }
  await finishDraft(page);
}

test.describe('Full network editing, symbols, legacy snapping, and Fund workflow', () => {
  test('complete lifecycle: create track, drag node, extend via S-curve, place stations & depot, build line, pick collapsible color, add/remove train, remove line/station/track', async ({ page }) => {
    test.slow();
    await openPlanner(page);

    // 1. Create a 1000 mm track via bare-map gauge popup
    await drawTrackViaBareMap(page, 'g1000', [[0.24, 0.52], [0.42, 0.52], [0.58, 0.52]]);
    let state = await plannerState(page);
    expect(state.tracks).toHaveLength(1);
    expect(state.tracks[0].gauge).toBe('g1000');
    expect(state.tracks[0].nodes).toBe(3);

    // 2. Selecting the track on the map highlights it in the sidebar panel
    const midPt = await routeSpot(page, 0, 0.5);
    await page.mouse.click(midPt.x, midPt.y);
    await expect(page.locator('#selectionSheet')).toBeVisible();
    await expect(page.locator('#linesListContent .line-item.active')).toHaveCount(1);

    // 3. Drag the interior node (index 1) and verify its coordinates move
    const beforeNode = await page.evaluate(() => [...project.tracks[0].latlngs[1]]);
    const dragStart = await nodeSpot(page, 0, 1);
    await drag(page, dragStart, { x: dragStart.x, y: dragStart.y - 45 });
    const afterNode = await page.evaluate(() => [...project.tracks[0].latlngs[1]]);
    expect(Math.abs(afterNode[0] - beforeNode[0])).toBeGreaterThan(0.0002);

    // 4. Click the last node -> verify S-curve extend icon (not +), extend track by 1 node
    const endNode = await nodeSpot(page, 0, 2);
    await page.mouse.click(endNode.x, endNode.y);
    const extendBtn = page.locator('.map-ctx-btn[data-ctx-action="extend-track"]');
    await expect(extendBtn).toBeVisible();
    const extendPath = await extendBtn.locator('svg path').getAttribute('d');
    expect(extendPath).toContain('C');
    await extendBtn.click();
    await clickMap(page, 0.68, 0.48);
    await finishDraft(page);
    expect((await plannerState(page)).tracks[0].nodes).toBe(4);

    // 5. Insert a node on the track, place a station, and drag that station along the track
    const segPt = await routeSpot(page, 0, 0.28);
    await page.mouse.click(segPt.x, segPt.y);
    await page.locator('.map-ctx-btn[data-ctx-action="add-node"]').click();
    expect((await plannerState(page)).tracks[0].nodes).toBe(5);

    const stPlacePt = await routeSpot(page, 0, 0.55);
    await page.mouse.click(stPlacePt.x, stPlacePt.y);
    await page.locator('.map-ctx-btn[data-ctx-action="add-station"]').click();
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(1);

    const stBefore = await page.evaluate(() => [...project.stations[0].latlng]);
    const stScreen = await stationSpot(page, 0);
    await drag(page, stScreen, { x: stScreen.x + 36, y: stScreen.y });
    const stAfter = await page.evaluate(() => [...project.stations[0].latlng]);
    expect(Math.hypot(stAfter[0] - stBefore[0], stAfter[1] - stBefore[1])).toBeGreaterThan(0.0001);

    // 6. Place a depot at the first endpoint (index 0)
    const startNode = await nodeSpot(page, 0, 0);
    await page.mouse.click(startNode.x, startNode.y);
    await page.locator('.map-ctx-btn[data-ctx-action="add-depot"]').click();
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(2);

    // 7. Build a line from the depot using the vertical line-builder popup
    const depotIdx = await page.evaluate(() => project.stations.findIndex(s => s.stationType === 'depot'));
    const depotScreen = await stationSpot(page, depotIdx);
    await page.mouse.click(depotScreen.x, depotScreen.y);
    await page.locator('#selectionSheet .sel-popup-btn-add-line').click();
    await expect(page.locator('.line-picker-popup')).toBeVisible();
    await page.locator('.line-picker-popup .line-picker-btn').first().click();
    await page.locator('.line-picker-popup .line-picker-finish').click();
    await expect.poll(async () => (await plannerState(page)).lines.length).toBe(1);
    expect((await plannerState(page)).lines[0].trains).toBe(1);

    // 8. Select the line -> sidebar switches to Lines & highlights it; test collapsible line color picker
    await page.locator('#linesList .sidebar-tab[data-tab="lines"]').click();
    await page.locator('#routesListContent .line-item').first().click();
    await expect(page.locator('#selectionSheet .line-color-picker')).toBeVisible();
    await expect(page.locator('#routesListContent .line-item.active')).toHaveCount(1);
    await expect(page.locator('#selectionSheet .line-color-palette')).toBeHidden();
    await page.locator('#selectionSheet .line-color-trigger').click();
    await expect(page.locator('#selectionSheet .line-color-palette')).toBeVisible();
    await page.locator('#selectionSheet .line-color-swatch[data-line-color="#dc2626"]').click();
    await expect(page.locator('#selectionSheet .line-color-palette')).toBeHidden();
    const colorCheck = await page.evaluate(() => ({
      lineColor: project.lines[0].color,
      trainColor: project.lines[0].trains[0]?.marker?.getElement?.()?.querySelector('.train-marker-shell')?.style?.getPropertyValue('--train-color'),
      savedColor: buildCanonicalProjectData().lines[0]?.color,
    }));
    expect(colorCheck).toEqual({ lineColor: '#dc2626', trainColor: '#dc2626', savedColor: '#dc2626' });

    // 9. Add a second train (+ Vlak), then select a train and remove it
    await page.locator('#selectionSheet .line-popup-add-train').click();
    expect((await plannerState(page)).lines[0].trains).toBe(2);
    await page.locator('#selectionSheet .line-popup-train-link').first().click();
    await page.locator('#selectionSheet .sel-popup-btn-delete').click();
    expect((await plannerState(page)).lines[0].trains).toBe(1);

    // 10. Remove the line, then remove a station, then remove the track (each via confirm dialog)
    await page.locator('#linesList .sidebar-tab[data-tab="lines"]').click();
    await page.locator('#routesListContent .line-item').first().click();
    await page.locator('#selectionSheet .sel-popup-btn-delete').click();
    await confirmDialog(page);
    await expect.poll(async () => (await plannerState(page)).lines.length).toBe(0);

    await page.locator('.station-marker').first().click();
    await expect(page.locator('#selectionSheet .sel-popup-btn-delete')).toBeVisible();
    await page.locator('#selectionSheet .sel-popup-btn-delete').click();
    await confirmDialog(page);
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(1);

    const trackSpot = await routeSpot(page, 0, 0.45);
    await page.mouse.click(trackSpot.x, trackSpot.y);
    await page.locator('#selectionSheet .sel-popup-btn-delete').click();
    await confirmDialog(page);
    await expect.poll(async () => (await plannerState(page)).tracks.length).toBe(0);
  });

  test('Map symbols section, station icon sizes stay centered, 3 vehicle styles, action order, density border, and Settings', async ({ page }) => {
    await openPlanner(page);
    await drawTrackViaBareMap(page, 'g1000', [[0.26, 0.50], [0.56, 0.50]]);
    const mid = await routeSpot(page, 0, 0.5);
    await page.mouse.click(mid.x, mid.y);
    await page.locator('.map-ctx-btn[data-ctx-action="add-station"]').click();
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(1);

    // Legend is in Map symbols accordion, not floating on the map
    await expect(page.locator('#group-symbols #trackLevelLegend')).toHaveCount(1);
    await expect(page.locator('#map #trackLevelLegend')).toHaveCount(0);

    // Open Map symbols and verify station icon size keeps marker centered on the track
    await page.locator('#group-symbols summary').click();
    const centerBefore = await page.evaluate(() => {
      const r = document.querySelector('.station-marker').getBoundingClientRect();
      return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: Math.round(r.width) };
    });
    await page.locator('#group-symbols [data-station-size="lg"]').click();
    await page.waitForTimeout(200);
    const centerLarge = await page.evaluate(() => {
      const r = document.querySelector('.station-marker').getBoundingClientRect();
      return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: Math.round(r.width) };
    });
    expect(centerLarge.w).toBeGreaterThan(centerBefore.w);
    expect(Math.abs(centerLarge.cx - centerBefore.cx)).toBeLessThan(2);
    expect(Math.abs(centerLarge.cy - centerBefore.cy)).toBeLessThan(2);

    // Switch through all 3 vehicle styles
    for (const style of ['articulated', 'sleek', 'classic']) {
      await page.locator(`#group-symbols [data-vehicle-style="${style}"]`).click();
      await expect(page.locator('#map')).toHaveAttribute('data-vehicle-style', style);
    }

    // Switch Structure <-> Grade legend mode inside Map symbols
    await page.locator('#group-symbols [data-mode="grade"]').click();
    await expect(page.locator('#group-symbols [data-mode="grade"]')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#group-symbols [data-mode="structure"]').click();
    await expect(page.locator('#group-symbols [data-mode="structure"]')).toHaveAttribute('aria-pressed', 'true');

    // Action button order: UGT (no arrow) first, no "null" text
    const actionIds = await page.locator('#projectActions button').evaluateAll(btns => btns.map(b => b.id));
    expect(actionIds[0]).toBe('openUgt');
    await expect(page.locator('#openUgt')).not.toContainText('↗');
    await expect(page.locator('#projectActions')).not.toContainText('null');

    // Density group border wraps Residents, Jobs, and density modes only
    await expect(page.locator('.density-layer-group #togglePopulationHeatmap')).toHaveCount(1);
    await expect(page.locator('.density-layer-group #toggleJobsHeatmap')).toHaveCount(1);
    await expect(page.locator('.density-layer-group #densityModeControl')).toHaveCount(1);
    await expect(page.locator('.density-layer-group #togglePublicLand')).toHaveCount(0);

    // Today's trams and trains: one control each, off, tracks only, or with vehicles
    await expect(page.locator('#existingNetworks [data-network]')).toHaveCount(2);
    await expect(page.locator('[data-network="tram"] button')).toHaveText(['Skriveno', 'Pruge', 'S vozilima']);

    // Settings tab: orange Report an issue button and theme switch
    await page.locator('#openSettingsPanel').click();
    await page.locator('#openSettingsPanel').click(); // a tab, so a second click stays
    const reportBg = await page.locator('#plannerFeedback').evaluate(el => getComputedStyle(el).backgroundColor);
    expect(reportBg).toBe('rgb(234, 88, 12)');
    await page.locator('#themeSwitch [data-theme-choice="dark"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-resolved-theme', 'dark');
    await page.locator('#themeSwitch [data-theme-choice="light"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-resolved-theme', 'light');
  });

  test('a city budget starts in the Play tab, parcel sale tints map & saves, expropriation bar fills smoothly, Draft plan links to UGT', async ({ page }) => {
    await openPlanner(page);

    // Mock single-parcel valuation endpoint: city parcel on left click, private parcel on right click
    await page.route('**/api/parcels/ownership-valuation*', route => {
      const url = new URL(route.request().url());
      const lat = Number(url.searchParams.get('lat'));
      const lng = Number(url.searchParams.get('lng'));
      const isCity = lng < 15.98;
      const poly = {
        type: 'Polygon',
        coordinates: [[[lng - 0.002, lat - 0.001], [lng + 0.002, lat - 0.001], [lng + 0.002, lat + 0.001], [lng - 0.002, lat + 0.001], [lng - 0.002, lat - 0.001]]],
      };
      return route.fulfill({
        json: isCity
          ? {
              parcel_id: 501,
              parcel_key: 'HR-335649-100/1',
              parcel_number: '100/1',
              district: 'TRNJE',
              area_m2: 10000,
              owners_count: 1,
              ownership_category: 'city',
              is_city_owned: true,
              is_public: true,
              is_road: false,
              is_sellable: true,
              rate_eur_m2: 1000,
              valuation_year: 2026,
              market_value_eur: 10000000,
              geometry: poly,
            }
          : {
              parcel_id: 502,
              parcel_key: 'HR-335649-200/2',
              parcel_number: '200/2',
              district: 'TRNJE',
              area_m2: 1500,
              owners_count: 2,
              ownership_category: 'private',
              is_city_owned: false,
              is_public: false,
              is_road: false,
              is_sellable: false,
              rate_eur_m2: 600,
              valuation_year: 2026,
              market_value_eur: 900000,
              geometry: poly,
            },
      });
    });

    // Opens with trains running and the date standing still, without a budget and without the old revenue HUD
    await expect(page.locator('#revenueHud')).toHaveCount(0);
    expect(await page.evaluate(() => [simClock.isPaused(), simClock.showsDate()])).toEqual([false, false]);
    await page.locator('#tabPlay').click();
    await expect(page.locator('[data-fund-body]')).toBeHidden();

    // Starting a budget brings its money and land controls; then let the years pass
    await page.locator('[data-fund-invite] [data-fund-action="start-budget"]').click();
    await expect(page.locator('[data-fund-body]')).toBeVisible();
    await expect(page.locator('[data-fund-invite]')).toBeHidden();
    await page.locator('[data-fund-action="play-pause"]').click();

    // Inspect city parcel -> verify Draft plan (UGT) link, then sell parcel
    await page.evaluate(() => inspectParcelValuationAt(L.latLng(45.80, 15.96)));
    await expect(page.locator('#selectionSheet .sel-parcel-badge')).toHaveText('Gradsko');
    await expect(page.locator('#selectionSheet .sel-popup-btn-ugt-plan')).toBeVisible();
    const ugtHref = await page.evaluate(() => window.UgtLink.parcelUrl(CITY_CONFIG.providers.ugtUrl, selectedObject.ref));
    expect(ugtHref).toContain('parcel=HR-335649-100%2F1');

    await page.locator('#selectionSheet .sel-popup-btn-sell').click();
    await expect(page.locator('#selectionSheet .sel-parcel-badge')).toHaveText('Privatno (prodano)');
    const soldCheck = await page.evaluate(() => ({
      overlay: document.querySelectorAll('path.fund-parcel.is-sold').length,
      savedSoldIds: buildCanonicalProjectData().game?.entries.filter(entry => entry.type === 'parcel').map(entry => entry.parcelId),
    }));
    expect(soldCheck.overlay).toBe(1);
    expect(soldCheck.savedSoldIds).toContain(501);

    // Inspect private parcel -> start expropriation -> verify bar fills live without replacing button DOM
    await page.evaluate(() => {
      window.__stableAdvBtn = document.querySelector('#sidebarPlayPanel [data-fund-action="advance-year"]');
      return inspectParcelValuationAt(L.latLng(45.80, 15.99));
    });
    await page.locator('#selectionSheet .sel-popup-btn-exprop').click();
    const bar = page.locator('.b-works-list progress');
    await expect(bar).toBeVisible();

    await page.waitForTimeout(1600);
    const liveProgress = await page.evaluate(() => ({
      sameBtnNode: document.querySelector('#sidebarPlayPanel [data-fund-action="advance-year"]') === window.__stableAdvBtn,
    }));
    expect(liveProgress.sameBtnNode).toBe(true);
    await expect(page.locator('#selectionSheet [data-works-status]')).toContainText('završava');

    // What was spent on land is listed, and loans show as owed
    await expect(page.locator('[data-fund-field="expropSpend"]')).toHaveText(/^−900.000 EUR$/);
    await expect(page.locator('[data-fund-row="borrowed"]')).toBeHidden();
    await page.locator('[data-fund-loan="10000000"]').click();
    await expect(page.locator('[data-fund-row="borrowed"]')).toBeVisible();

    // It takes a year and a half: well under way after one year, the city's after two
    const skipYear = page.locator('#sidebarPlayPanel [data-fund-action="advance-year"]');
    await skipYear.click();
    expect(await bar.evaluate(element => element.value)).toBeGreaterThan(65);
    await skipYear.click();
    await expect(bar).toHaveCount(0);
    await expect(page.locator('.toast', { hasText: '200/2 sada je gradska' })).toBeVisible();
    await expect(page.locator('[data-fund-list="exprop"]')).toContainText('200/2');
    expect(await page.evaluate(() => document.querySelectorAll('path.fund-parcel.is-acquired').length)).toBe(1);
  });
});
