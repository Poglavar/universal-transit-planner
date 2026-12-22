'use strict';

const { test, expect } = require('@playwright/test');
const {
  barButton,
  clickMap,
  clickRoute,
  drag,
  drawRoute,
  nodeSpot,
  openPlanner,
  plannerState,
  sheet,
  stationSpot,
} = require('./planner-ui.cjs');

test.describe('contextual map-click editing', () => {
  test.beforeEach(async ({ page }) => {
    await openPlanner(page);
  });

  test('clicking bare map opens point catchment dialog without walk popup and shows gauge choice buttons', async ({ page }) => {
    await clickMap(page, 0.5, 0.5);

    await expect(page.locator('.walk-popup-pill')).toHaveCount(0);
    await expect(page.locator('#catchmentStats')).toBeHidden();
    await expect(page.locator('#mapActionPanel')).toHaveCount(0);
    await expect(page.locator('#undoMapAction')).toBeHidden();

    const dialog = sheet(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Doseg pješaka');
    await expect(dialog.locator('.sel-walk-link')).toBeVisible();
    await expect(dialog).toContainText('Stanovnika');
    await expect(dialog).toContainText('Radnih mjesta');
    await expect(dialog.locator('.sel-popup-btn-3d')).toHaveCount(0);
    await expect(dialog.locator('.sel-popup-btn-delete')).toHaveCount(0);

    await expect(page.locator('.map-ctx-btn[data-ctx-action="start-track-g1000"]')).toBeVisible();
    await expect(page.locator('.map-ctx-btn[data-ctx-action="start-track-g1435"]')).toBeVisible();
  });

  test('choosing a gauge on bare map places node 1 in that gauge, shows floating Undo, and draws a track without an edit bar', async ({ page }) => {
    await clickMap(page, 0.36, 0.48);
    const start1000 = page.locator('.map-ctx-btn[data-ctx-action="start-track-g1000"]');
    await expect(start1000).toBeVisible();
    await start1000.click();

    expect(await page.evaluate(() => currentMode)).toBe('drawLine');
    expect(await page.evaluate(() => currentLinePoints.length)).toBe(1);
    expect(await page.evaluate(() => draftGauge())).toBe('g1000');
    await expect(page.locator('.draft-finish-btn')).toHaveCount(0);
    await expect(page.locator('.draft-cancel-node-btn')).toBeVisible();
    await expect(page.locator('#undoMapAction')).toBeVisible();
    await expect(page.locator('#mapActionPanel')).toHaveCount(0);
    await expect(page.locator('#touchDrawPill')).toBeHidden();
    await expect(sheet(page)).toBeHidden();

    await clickMap(page, 0.52, 0.52);
    await expect(page.locator('.draft-finish-btn')).toBeVisible();
    await expect(page.locator('.draft-cancel-node-btn')).toBeVisible();
    // Clicking floating Undo removes the last placed node.
    await page.locator('#undoMapAction').click();
    expect(await page.evaluate(() => currentLinePoints.length)).toBe(1);
    await clickMap(page, 0.52, 0.52);
    // Clicking × cancels the last placed node; re-placing and clicking ✓ finishes.
    await page.locator('.draft-cancel-node-btn').click();
    expect(await page.evaluate(() => currentLinePoints.length)).toBe(1);
    await clickMap(page, 0.52, 0.52);
    await clickMap(page, 0.68, 0.48);
    await expect(page.locator('.draft-finish-btn')).toBeVisible();
    await page.locator('.draft-finish-btn').click();

    await expect.poll(async () => (await plannerState(page)).tracks.map(t => t.nodes)).toEqual([3]);
    expect(await page.evaluate(() => project.tracks[0].gauge)).toBe('g1000');
    expect(await page.evaluate(() => currentMode)).toBe('explore');
    await expect(page.locator('.draft-finish-btn')).toHaveCount(0);
    await expect(page.locator('.vertex-midpoint-handle')).toHaveCount(0);
    await expect(page.locator('.vertex-handle.vertex-handle-direct')).toHaveCount(3);
  });

  test('clicking an existing track shows Node and Station icons above the click', async ({ page }) => {
    await drawRoute(page, [[0.34, 0.48], [0.68, 0.48]]);

    await clickRoute(page, 0, 0.5);
    await expect(sheet(page)).toBeVisible();
    const addNodeBtn = page.locator('.map-ctx-btn[data-ctx-action="add-node"]');
    const addStationBtn = page.locator('.map-ctx-btn[data-ctx-action="add-station"]');
    await expect(addNodeBtn).toBeVisible();
    await expect(addStationBtn).toBeVisible();
    await expect(page.locator('.map-ctx-anchor-dot')).toBeVisible();
    // Moving the mouse away keeps the clicked point marked while the popup stays open.
    await page.mouse.move(20, 20);
    await expect(page.locator('.map-ctx-anchor-dot')).toBeVisible();

    await addNodeBtn.click();
    await expect.poll(async () => (await plannerState(page)).tracks[0].nodes).toBe(3);
    await expect(page.locator('.map-ctx-pill')).toHaveCount(0);
    await expect(page.locator('.map-ctx-anchor-dot')).toHaveCount(0);
    await expect(page.locator('.vertex-handle.is-selected')).toHaveCount(0);
    await expect(page.locator('.vertex-handle.vertex-handle-fresh')).toHaveCount(0);

    await clickRoute(page, 0, 0.3);
    await expect(addStationBtn).toBeVisible();
    await addStationBtn.click();
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(1);
    const stationType = await page.evaluate(() => project.stations[0].stationType);
    expect(stationType).toBe('normal');
  });

  test('dragging a node or station in browse mode moves it directly without showing context icons', async ({ page }) => {
    await drawRoute(page, [[0.3, 0.5], [0.5, 0.5], [0.7, 0.5]]);

    // Place a station via the track context menu.
    await clickRoute(page, 0, 0.25);
    await page.locator('.map-ctx-btn[data-ctx-action="add-station"]').click();
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(1);

    // Drag the middle node directly in explore mode.
    const beforeNode = await page.evaluate(() => [...project.tracks[0].latlngs[1]]);
    const mid = await nodeSpot(page, 0, 1);
    await drag(page, mid, { x: mid.x, y: mid.y - 48 });

    await expect.poll(async () => {
      const after = await page.evaluate(() => project.tracks[0].latlngs[1]);
      return Math.hypot(after[0] - beforeNode[0], after[1] - beforeNode[1]);
    }).toBeGreaterThan(0.0002);
    expect(await page.evaluate(() => currentMode)).toBe('explore');
    await expect(page.locator('.map-ctx-pill')).toHaveCount(0);

    // Drag the station along the track directly in explore mode.
    const beforeStation = await page.evaluate(() => [...project.stations[0].latlng]);
    const st = await stationSpot(page, 0);
    await drag(page, st, { x: st.x + 55, y: st.y });

    await expect.poll(async () => {
      const after = await page.evaluate(() => project.stations[0].latlng);
      return Math.hypot(after[0] - beforeStation[0], after[1] - beforeStation[1]);
    }).toBeGreaterThan(0.0002);
    await expect(page.locator('.map-ctx-pill')).toHaveCount(0);
  });

  test('node click shows Depot, Extend and Remove on ends, and only Remove on interior nodes', async ({ page }) => {
    await drawRoute(page, [[0.3, 0.5], [0.5, 0.5], [0.7, 0.5]]);

    // Interior node: only Remove, never Depot.
    const mid = await nodeSpot(page, 0, 1);
    await page.mouse.click(mid.x, mid.y);
    await expect(page.locator('.map-ctx-btn[data-ctx-action="add-depot"]')).toHaveCount(0);
    await expect(page.locator('.map-ctx-btn[data-ctx-action="remove-node"]')).toBeEnabled();

    // End node: Extend first, then Depot, then Remove; never rendered as "(+)".
    await expect(page.locator('.vertex-handle-extend')).toHaveCount(0);
    const end = await nodeSpot(page, 0, 2);
    await page.mouse.click(end.x, end.y);
    const actionsOrder = await page.locator('.map-ctx-btn').evaluateAll(els => els.map(el => el.dataset.ctxAction));
    expect(actionsOrder).toEqual(['extend-track', 'add-depot', 'remove-node']);
    const depotBtn = page.locator('.map-ctx-btn[data-ctx-action="add-depot"]');
    await expect(depotBtn).toBeEnabled();
    await expect(page.locator('.map-ctx-btn[data-ctx-action="extend-track"]')).toBeEnabled();
    await expect(page.locator('.map-ctx-btn[data-ctx-action="remove-node"]')).toBeEnabled();

    // Placing a depot at the track end works cleanly.
    await depotBtn.click();
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(1);
    expect(await page.evaluate(() => project.stations[0].stationType)).toBe('depot');

    // Removing the interior node via its icon drops node count from 3 to 2.
    const midAgain = await nodeSpot(page, 0, 1);
    await page.mouse.click(midAgain.x, midAgain.y);
    await page.locator('.map-ctx-btn[data-ctx-action="remove-node"]').click();
    await expect.poll(async () => (await plannerState(page)).tracks[0].nodes).toBe(2);
  });

  test('hovering near a track shows a snapped preview node, and moving away hides it', async ({ page }) => {
    await drawRoute(page, [[0.34, 0.48], [0.68, 0.48]]);
    const nearTrack = await page.evaluate(() => {
      const track = project.tracks[0];
      const rect = map.getContainer().getBoundingClientRect();
      const a = map.latLngToContainerPoint(track.latlngs[0]);
      const b = map.latLngToContainerPoint(track.latlngs[1]);
      return { x: rect.left + (a.x + b.x) / 2, y: rect.top + (a.y + b.y) / 2 + 8 };
    });

    await page.mouse.move(nearTrack.x, nearTrack.y);
    await expect(page.locator('.vertex-handle-preview')).toBeVisible();

    await page.mouse.move(nearTrack.x, nearTrack.y + 80);
    await expect(page.locator('.vertex-handle-preview')).toHaveCount(0);
  });

  test('clicking upper-left map pans the point and gauge popup clear of the catchment dialog', async ({ page }) => {
    await clickMap(page, 0.14, 0.18);
    await expect(sheet(page)).toBeVisible();
    await expect(page.locator('.map-ctx-pill')).toBeVisible();

    await expect.poll(async () => page.evaluate(() => {
      const sheetRect = document.getElementById('selectionSheet').getBoundingClientRect();
      const pillRect = document.querySelector('.map-ctx-pill').getBoundingClientRect();
      const overlaps = pillRect.right > sheetRect.left
        && pillRect.left < sheetRect.right
        && pillRect.bottom > sheetRect.top
        && pillRect.top < sheetRect.bottom;
      return overlaps;
    })).toBe(false);
  });

  test('clicking an existing route in the upper-left pans the popup and click dot clear of the route dialog', async ({ page }) => {
    await drawRoute(page, [[0.10, 0.22], [0.46, 0.22]]);
    await clickRoute(page, 0, 0.2);

    await expect(sheet(page)).toBeVisible();
    await expect(page.locator('.map-ctx-pill')).toBeVisible();
    await expect(page.locator('.map-ctx-anchor-dot')).toBeVisible();

    await expect.poll(async () => page.evaluate(() => {
      const sheetRect = document.getElementById('selectionSheet').getBoundingClientRect();
      const pillRect = document.querySelector('.map-ctx-pill').getBoundingClientRect();
      const dotRect = document.querySelector('.map-ctx-anchor-dot').getBoundingClientRect();
      const intersects = (a, b) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
      return intersects(pillRect, sheetRect) || intersects(dotRect, sheetRect);
    })).toBe(false);
  });

  test('pencil toggles Browse (read-only) vs Edit mode with no edit bar and no Electrification button', async ({ page }) => {
    // Blank ?new=1 starts with Edit ON and no expanding edit bar.
    expect(await page.evaluate(() => isEditingUnlocked())).toBe(true);
    await expect(page.locator('#toggleMapActions')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#mapActionPanel')).toHaveCount(0);
    await expect(page.locator('#undoMapAction')).toBeHidden();

    await drawRoute(page, [[0.34, 0.48], [0.68, 0.48]]);
    // Track dialog has Ukloni (with trash icon) and NO Electrification button.
    await clickRoute(page, 0, 0.5);
    await expect(sheet(page).locator('.sel-popup-btn-delete')).toBeVisible();
    await expect(sheet(page).locator('.sel-popup-btn-electrify')).toHaveCount(0);

    // Toggle Edit OFF via the pencil button: read-only Browse mode.
    await page.locator('#toggleMapActions').click();
    expect(await page.evaluate(() => isEditingUnlocked())).toBe(false);
    await expect(page.locator('#toggleMapActions')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#undoMapAction')).toBeHidden();
    await expect(page.locator('.vertex-handle')).toHaveCount(0);
    await expect(page.locator('.map-ctx-pill')).toHaveCount(0);
    await expect(sheet(page).locator('.sel-popup-btn-delete')).toHaveCount(0);
    await expect(page.locator('[data-del-track-id]')).toHaveCount(0);

    // Clicking bare map in Browse mode opens catchment dialog WITHOUT gauge choices.
    await page.keyboard.press('Escape');
    await clickMap(page, 0.5, 0.65);
    await expect(sheet(page)).toBeVisible();
    await expect(page.locator('.map-ctx-pill')).toHaveCount(0);

    // Clicking the track in Browse mode inspects it WITHOUT Node|Station popup or Ukloni.
    await clickRoute(page, 0, 0.5);
    await expect(sheet(page)).toBeVisible();
    await expect(page.locator('.map-ctx-pill')).toHaveCount(0);
    await expect(sheet(page).locator('.sel-popup-btn-delete')).toHaveCount(0);

    // Toggle Edit back ON via the pencil button: handles and Ukloni return.
    await page.locator('#toggleMapActions').click();
    expect(await page.evaluate(() => isEditingUnlocked())).toBe(true);
    await expect(page.locator('#toggleMapActions')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.vertex-handle')).toHaveCount(2);
    await expect(sheet(page).locator('.sel-popup-btn-delete')).toBeVisible();
  });

  test('recalculating Doseg disables and spins only the Doseg section, keeping the rest of the side panel usable', async ({ page }) => {
    await drawRoute(page, [[0.34, 0.48], [0.68, 0.48]]);
    await clickRoute(page, 0, 0.5);
    await page.locator('.map-ctx-btn[data-ctx-action="add-station"]').click();
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(1);

    let releaseCatchment;
    const catchmentHeld = new Promise(resolve => { releaseCatchment = resolve; });
    await page.route('**/api/transit/station-catchment', async route => {
      await catchmentHeld;
      await route.fulfill({ json: { catchmentPolygon: null, catchmentPopulation: 1800, catchmentJobs: 900 } });
    });

    await page.locator('#group-doseg summary').click();
    await expect(page.locator('#walkMinutes')).toBeEnabled();

    // Trigger walk-time recalculation (10 -> 15 min).
    await page.locator('label.walk-time-option').filter({ hasText: '15' }).click();

    // Full-panel #loading overlay must stay hidden; only #group-doseg spins and disables its controls.
    await expect(page.locator('#loading')).toBeHidden();
    await expect(page.locator('#group-doseg')).toHaveClass(/is-recalculating/);
    await expect(page.locator('#walkMinutes')).toBeDisabled();
    await expect(page.locator('#group-doseg .b-reach-summary-spinner')).toBeVisible();

    // Other sections of the side panel remain enabled and interactive while Doseg recalculates.
    const simToggle = page.locator('#toggleTimeFlow');
    const beforeSim = await simToggle.isChecked();
    await expect(simToggle).toBeEnabled();
    await page.locator('label[for="toggleTimeFlow"]').click();
    expect(await simToggle.isChecked()).toBe(!beforeSim);

    releaseCatchment();
    await expect(page.locator('#walkMinutes')).toBeEnabled();
    await expect(page.locator('#group-doseg')).not.toHaveClass(/is-recalculating/);
  });
});
