'use strict';

const { test, expect } = require('@playwright/test');
const {
  barButton,
  clickMap,
  clickRoute,
  drag,
  drawRoute,
  nodeSpot,
  openGaugeChoice,
  openPlanner,
  plannerState,
  sheet,
  stationSpot,
} = require('./planner-ui.cjs');

test.describe('contextual map-click editing', () => {
  test.beforeEach(async ({ page }) => {
    await openPlanner(page);
  });

  test('clicking bare map opens point catchment dialog without walk popup and offers a + that opens the gauge choice', async ({ page }) => {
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

    // Only the "+" is offered at first; the gauges replace it once it is clicked.
    const offered = () => page.locator('.map-ctx-btn').evaluateAll(els => els.map(el => el.dataset.ctxAction));
    await expect.poll(offered).toEqual(['new-track']);
    await page.locator('.map-ctx-btn[data-ctx-action="new-track"]').click();
    await expect.poll(offered).toEqual(['start-track-g1000', 'start-track-g1435']);
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => ({ mode: currentMode, points: currentLinePoints.length }))).toEqual({ mode: 'explore', points: 0 });
  });

  test('clicking bare map a second time and changing walking time while Doseg pješaka is open never hangs', async ({ page }) => {
    const poly = {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { contour: 10 },
        geometry: {
          type: 'Polygon',
          coordinates: [[[15.95, 45.80], [15.97, 45.80], [15.97, 45.82], [15.95, 45.82], [15.95, 45.80]]],
        },
      }],
    };
    let statsCall = 0;
    await page.route('**/isochrone', route => route.fulfill({ json: poly }));
    await page.route('**/buildings/catchment-stats', route => {
      statsCall += 1;
      return route.fulfill({ json: { catchment_population: 1000 * statsCall, catchment_jobs: 500 * statsCall } });
    });

    // First bare-map click resolves cleanly.
    await clickMap(page, 0.45, 0.50);
    await expect(sheet(page)).toContainText('1.000');
    await expect(sheet(page).locator('.sel-inline-spinner')).toHaveCount(0);

    // Second bare-map click while the first Doseg pješaka dialog is STILL open
    // must not invalidate its own request token or hang on spinners.
    await clickMap(page, 0.55, 0.55);
    await expect(sheet(page)).toContainText('2.000');
    await expect(sheet(page).locator('.sel-inline-spinner')).toHaveCount(0);

    // Changing walk time while Doseg pješaka is open must also resolve cleanly.
    await page.locator('#group-doseg summary').click();
    await page.locator('label.walk-time-option').filter({ hasText: '15' }).click();
    await expect(sheet(page)).toContainText('15 min');
    await expect(sheet(page)).toContainText('3.000');
    await expect(sheet(page).locator('.sel-inline-spinner')).toHaveCount(0);

    // Turning catchment Off and back to 10 min must update the open Doseg pješaka dialog immediately.
    await page.locator('label.walk-time-option').first().click();
    await expect(sheet(page)).toContainText('Doseg isključen.');
    await page.locator('label.walk-time-option').filter({ hasText: '10' }).click();
    await expect(sheet(page)).toContainText('10 min');
    await expect(sheet(page)).toContainText('4.000');
    await expect(sheet(page).locator('.sel-inline-spinner')).toHaveCount(0);
  });

  test('clicking a station emphasizes its own catchment border and softens neighboring catchments', async ({ page }) => {
    const polyFor = (lng, lat) => ({
      type: 'Polygon',
      coordinates: [[[lng - 0.008, lat - 0.006], [lng + 0.008, lat - 0.006], [lng + 0.008, lat + 0.006], [lng - 0.008, lat + 0.006], [lng - 0.008, lat - 0.006]]],
    });
    await page.route('**/api/transit/station-catchment', route => {
      const body = route.request().postDataJSON?.() || {};
      return route.fulfill({
        json: {
          catchmentPolygon: polyFor(body.lng ?? 15.97, body.lat ?? 45.81),
          catchmentPopulation: 1500,
          catchmentJobs: 700,
        },
      });
    });

    await drawRoute(page, [[0.30, 0.50], [0.62, 0.50]]);
    await clickRoute(page, 0, 0.30);
    await page.locator('.map-ctx-btn[data-ctx-action="add-station"]').click();
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(1);

    await clickRoute(page, 0, 0.70);
    await page.locator('.map-ctx-btn[data-ctx-action="add-station"]').click();
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(2);

    const readStyles = () => page.evaluate(() => project.stations.map(s => {
      const child = Object.values(s.catchmentLayer?._layers || {})[0];
      return child ? { weight: child.options.weight, color: child.options.color, opacity: child.options.opacity } : null;
    }));

    // Idle: both catchments have weight 1.
    expect((await readStyles()).map(s => s.weight)).toEqual([1, 1]);

    // Click station 0: station 0 border is emphasized (weight 3.5), station 1 is dimmed.
    const st0 = await stationSpot(page, 0);
    await page.mouse.click(st0.x, st0.y);
    await expect(sheet(page)).toBeVisible();
    const after0 = await readStyles();
    expect(after0[0].weight).toBe(3.5);
    expect(after0[0].color).toBe('#312e81');
    expect(after0[1].weight).toBe(1);
    expect(after0[1].opacity).toBeLessThan(0.6);

    // Click station 1: emphasis moves cleanly to station 1.
    const st1 = await stationSpot(page, 1);
    await page.mouse.click(st1.x, st1.y);
    const after1 = await readStyles();
    expect(after1[1].weight).toBe(3.5);
    expect(after1[0].weight).toBe(1);

    // Close station dialog: both catchments return to normal style.
    await sheet(page).locator('.popup-close').click();
    expect((await readStyles()).map(s => s.weight)).toEqual([1, 1]);
  });

  test('choosing a gauge on bare map places node 1 in that gauge, shows floating Undo, and draws a track without an edit bar', async ({ page }) => {
    await clickMap(page, 0.36, 0.48);
    await (await openGaugeChoice(page, 'g1000')).click();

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
    test.slow();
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

  test('clicking upper-left map pans the point and the gauge choice clear of the catchment dialog', async ({ page }) => {
    await clickMap(page, 0.14, 0.18);
    await expect(sheet(page)).toBeVisible();
    await openGaugeChoice(page);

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

  test('Browse (read-only) vs Edit mode uses ephemeral track-click edit pill with no top-right pencil, edit bar, or Electrification button', async ({ page }) => {
    // Blank ?new=1 starts with Edit ON, no top-right pencil button, and no expanding edit bar.
    expect(await page.evaluate(() => isEditingUnlocked())).toBe(true);
    await expect(page.locator('#toggleMapActions')).toHaveCount(0);
    await expect(page.locator('#mapActionPanel')).toHaveCount(0);
    await expect(page.locator('#undoMapAction')).toBeHidden();

    await drawRoute(page, [[0.34, 0.48], [0.68, 0.48]]);
    // Track dialog has Ukloni (with trash icon) and NO Electrification button.
    await clickRoute(page, 0, 0.5);
    await expect(sheet(page).locator('.sel-popup-btn-delete')).toBeVisible();
    await expect(sheet(page).locator('.sel-popup-btn-electrify')).toHaveCount(0);

    // Lock editing into read-only Browse mode (same state as opening a saved project).
    await page.evaluate(() => setEditUnlocked(false));
    expect(await page.evaluate(() => isEditingUnlocked())).toBe(false);
    await expect(page.locator('#undoMapAction')).toBeHidden();
    await expect(page.locator('.vertex-handle')).toHaveCount(0);
    await expect(page.locator('.map-ctx-pill')).toHaveCount(0);
    await expect(sheet(page).locator('.sel-popup-btn-delete')).toHaveCount(0);
    await expect(page.locator('[data-del-track-id]')).toHaveCount(0);

    // Clicking bare map in Browse mode opens catchment dialog and an ephemeral 10s "+"
    // (without unlocking edit until a gauge is clicked).
    await page.keyboard.press('Escape');
    await clickMap(page, 0.5, 0.65);
    await expect(sheet(page)).toBeVisible();
    await openGaugeChoice(page);
    expect(await page.evaluate(() => isEditingUnlocked())).toBe(false);

    // Clicking the track in Browse mode inspects it WITHOUT Node|Station or Ukloni,
    // and shows the ephemeral non-binding icon-only edit pill next to the cursor.
    await clickRoute(page, 0, 0.5);
    await expect(sheet(page)).toBeVisible();
    await expect(page.locator('.map-ctx-btn[data-ctx-action="add-node"]')).toHaveCount(0);
    await expect(page.locator('.map-ctx-btn[data-ctx-action="unlock-edit"]')).toBeVisible();
    await expect(sheet(page).locator('.sel-popup-btn-delete')).toHaveCount(0);

    // Clicking the ephemeral edit pill unlocks editing directly.
    await page.locator('.map-ctx-btn[data-ctx-action="unlock-edit"]').click();
    expect(await page.evaluate(() => isEditingUnlocked())).toBe(true);
    await expect(page.locator('.vertex-handle')).toHaveCount(2);
    await expect(sheet(page).locator('.sel-popup-btn-delete')).toBeVisible();
    await expect(page.locator('.map-ctx-btn[data-ctx-action="add-node"]')).toBeVisible();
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
    await page.locator('#tabPlay').click();
    await expect(page.locator('[data-fund-action="play-pause"]')).toBeEnabled();
    await page.locator('#tabDraw').click();

    releaseCatchment();
    await expect(page.locator('#walkMinutes')).toBeEnabled();
    await expect(page.locator('#group-doseg')).not.toHaveClass(/is-recalculating/);
  });

  test('1435 mm track drawing, canceling node 1, extending from end node, and branching onto an existing track', async ({ page }) => {
    // Cancel draft immediately after placing node 1 via × -> returns cleanly to explore with 0 tracks.
    await clickMap(page, 0.35, 0.55);
    await (await openGaugeChoice(page, 'g1435')).click();
    expect(await page.evaluate(() => ({ mode: currentMode, pts: currentLinePoints.length, gauge: draftGauge() }))).toEqual({
      mode: 'drawLine', pts: 1, gauge: 'g1435',
    });
    await page.locator('.draft-cancel-node-btn').click();
    await expect.poll(() => page.evaluate(() => ({ mode: currentMode, tracks: project.tracks.length }))).toEqual({
      mode: 'explore', tracks: 0,
    });

    // Draw a 1435 mm track and finish via Enter key.
    await clickMap(page, 0.30, 0.50);
    await (await openGaugeChoice(page, 'g1435')).click();
    await clickMap(page, 0.50, 0.50);
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => ({
      mode: currentMode,
      tracks: project.tracks.map(t => ({ gauge: t.gauge, nodes: t.latlngs.length })),
    }))).toEqual({
      mode: 'explore',
      tracks: [{ gauge: 'g1435', nodes: 2 }],
    });

    // Extend the track from its end node via node popup "+" (inherits 1435 mm without gauge popup).
    const end = await nodeSpot(page, 0, 1);
    await page.mouse.click(end.x, end.y);
    await page.locator('.map-ctx-btn[data-ctx-action="extend-track"]').click();
    expect(await page.evaluate(() => ({ mode: currentMode, extending: Boolean(extendingTrack), gauge: draftGauge() }))).toEqual({
      mode: 'drawLine', extending: true, gauge: 'g1435',
    });
    await clickMap(page, 0.68, 0.50);
    await page.locator('.draft-finish-btn').click();
    await expect.poll(async () => (await plannerState(page)).tracks[0].nodes).toBe(3);

    // Branch a second 1435 mm track and snap-join its end onto the middle node
    // of the first track -> splits track 1 at the junction + adds branch = 3 tracks.
    await clickMap(page, 0.50, 0.30);
    await (await openGaugeChoice(page, 'g1435')).click();
    const joinTarget = await nodeSpot(page, 0, 1);
    await page.mouse.move(joinTarget.x, joinTarget.y);
    await page.mouse.click(joinTarget.x, joinTarget.y);
    await expect.poll(() => page.evaluate(() => ({
      mode: currentMode,
      tracks: project.tracks.length,
    }))).toEqual({ mode: 'explore', tracks: 3 });
  });

  test('floating Undo reverts drags, node insertions, and new tracks, then hides when history is empty', async ({ page }) => {
    await expect(page.locator('#undoMapAction')).toBeHidden();
    await drawRoute(page, [[0.30, 0.50], [0.62, 0.50]]);
    // Drawing a track pushes an undoable step onto the edit stack.
    await expect(page.locator('#undoMapAction')).toBeVisible();

    // Insert a middle node via track context menu.
    await clickRoute(page, 0, 0.5);
    await page.locator('.map-ctx-btn[data-ctx-action="add-node"]').click();
    await expect.poll(async () => (await plannerState(page)).tracks[0].nodes).toBe(3);

    // Drag the new middle node -> Undo reverts drag, then insertion, then new track, then hides.
    const beforeDrag = await page.evaluate(() => [...project.tracks[0].latlngs[1]]);
    const mid = await nodeSpot(page, 0, 1);
    await drag(page, mid, { x: mid.x, y: mid.y - 45 });
    await expect.poll(async () => {
      const p = await page.evaluate(() => project.tracks[0].latlngs[1]);
      return Math.hypot(p[0] - beforeDrag[0], p[1] - beforeDrag[1]);
    }).toBeGreaterThan(0.0002);

    await page.locator('#undoMapAction').click();
    await expect.poll(async () => {
      const p = await page.evaluate(() => project.tracks[0].latlngs[1]);
      return Math.hypot(p[0] - beforeDrag[0], p[1] - beforeDrag[1]);
    }).toBeLessThan(0.00005);

    await page.locator('#undoMapAction').click();
    await expect.poll(async () => (await plannerState(page)).tracks[0].nodes).toBe(2);

    await page.locator('#undoMapAction').click();
    await expect.poll(async () => (await plannerState(page)).tracks.length).toBe(0);
    await expect(page.locator('#undoMapAction')).toBeHidden();
  });

  test('full route (Linija) lifecycle: place stations & depot, build line, add train, cover clock on station dialog, remove station & track', async ({ page }) => {
    await drawRoute(page, [[0.26, 0.50], [0.44, 0.50], [0.62, 0.50]], { gauge: 'g1000' });

    // Place a depot at the left end node and two normal stations along the track.
    const leftEnd = await nodeSpot(page, 0, 0);
    await page.mouse.click(leftEnd.x, leftEnd.y);
    await page.locator('.map-ctx-btn[data-ctx-action="add-depot"]').click();
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(1);

    await clickRoute(page, 0, 0.35);
    await page.locator('.map-ctx-btn[data-ctx-action="add-station"]').click();
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(2);

    await clickRoute(page, 0, 0.78);
    await page.locator('.map-ctx-btn[data-ctx-action="add-station"]').click();
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(3);

    // Close any open route dialog, then, with time running in the floating .sim-panel clock,
    // verify clicking a station opens #selectionSheet and hides .sim-panel cleanly.
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toBeHidden();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.sim-panel')).display)).not.toBe('none');
    const st1 = await stationSpot(page, 1);
    await page.mouse.click(st1.x, st1.y);
    await expect(sheet(page)).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.sim-panel')).display)).toBe('none');

    // Closing the station dialog restores .sim-panel and uncovers the depot at the left end.
    await sheet(page).locator('.popup-close').click();
    await expect(sheet(page)).toBeHidden();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.sim-panel')).display)).not.toBe('none');

    // Click the depot to open Remiza 1 dialog and click "Dodaj liniju".
    const depot = await stationSpot(page, 0);
    await page.mouse.click(depot.x, depot.y);
    const newLineBtn = sheet(page).locator('.sel-popup-btn-add-line');
    await expect(newLineBtn).toBeVisible();
    await newLineBtn.click();

    // Add both reachable stations and finish in 3 consecutive clicks at the SAME cursor spot,
    // with the popup stacked vertically above all station tooltips.
    const picker = page.locator('.line-picker-popup');
    await expect(picker).toBeVisible();
    expect(await picker.evaluate(el => Number(getComputedStyle(el).zIndex))).toBeGreaterThanOrEqual(1000);
    await expect(picker.locator('.line-picker-btn, .line-picker-finish, .line-picker-cancel')).toHaveCount(3);
    await expect(picker.locator('.line-color-trigger')).toHaveCount(1);
    await expect(picker.locator('.line-picker-btn')).toContainText('Sljedeća:');
    await expect(picker.locator('.line-picker-finish')).toBeDisabled();

    const firstBox = await picker.locator('.line-picker-btn').first().boundingBox();
    const clickX = firstBox.x + firstBox.width / 2;
    const clickY = firstBox.y + firstBox.height / 2;
    await page.mouse.click(clickX, clickY); // adds station 1
    await expect(picker.locator('.line-picker-finish')).toBeEnabled();
    await page.mouse.click(clickX, clickY); // adds station 2 without moving cursor
    await expect(picker.locator('.line-picker-btn')).toHaveCount(0);
    await expect(picker.locator('.line-picker-finish')).toHaveClass(/is-primary-action/);
    await page.mouse.click(clickX, clickY); // clicks Finish without moving cursor

    await expect.poll(async () => (await plannerState(page)).lines.length).toBe(1);
    expect(await page.evaluate(() => project.lines[0].stationIds.length)).toBe(3);

    // Switch sidebar to Linije tab, open L1 dialog, and add a second train via "+ Vlak".
    await page.locator('.sidebar-tab[data-tab="lines"]').click();
    await expect(page.locator('#routesListContent .line-item')).toHaveCount(1);
    await page.locator('#routesListContent .line-item').first().click();
    await expect(sheet(page).locator('.line-popup-add-train')).toBeVisible();
    const trainsBefore = await page.evaluate(() => project.lines[0].trains?.length || 0);
    await sheet(page).locator('.line-popup-add-train').click();
    await expect.poll(() => page.evaluate(() => project.lines[0].trains?.length || 0)).toBe(trainsBefore + 1);

    // Delete L1 via its dialog's Ukloni button + confirmation modal.
    await sheet(page).locator('.sel-popup-btn-delete').click();
    await expect(page.locator('#confirmModalOk')).toBeVisible();
    await page.locator('#confirmModalOk').click();
    await expect.poll(async () => (await plannerState(page)).lines.length).toBe(0);

    // Remove a normal station via its dialog's Ukloni button + confirmation modal.
    const st1After = await stationSpot(page, 1);
    await page.mouse.click(st1After.x, st1After.y);
    await expect(sheet(page).locator('.sel-popup-btn-delete')).toBeVisible();
    await sheet(page).locator('.sel-popup-btn-delete').click();
    await expect(page.locator('#confirmModalOk')).toBeVisible();
    await page.locator('#confirmModalOk').click();
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(2);

    // Remove the track via its dialog's Ukloni button + confirmation modal.
    await clickRoute(page, 0, 0.35);
    await expect(sheet(page).locator('.sel-popup-btn-delete')).toBeVisible();
    await sheet(page).locator('.sel-popup-btn-delete').click();
    await expect(page.locator('#confirmModalOk')).toBeVisible();
    await page.locator('#confirmModalOk').click();
    await expect.poll(async () => (await plannerState(page)).tracks.length).toBe(0);
  });
});

test.describe('touch-only draw pill', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('shows minimal bottom-center Add point pill only while drawing on touch screens', async ({ page }) => {
    await openPlanner(page);
    const menu = page.locator('#toggleControls');
    if (await menu.getAttribute('aria-expanded') === 'true') await menu.click();

    await expect(page.locator('#touchDrawPill')).toBeHidden();
    await expect(page.locator('#mapCenterTarget')).toBeHidden();

    // Tap empty map -> "+" -> choose 1435 mm -> touch draw pill and center target appear.
    await clickMap(page, 0.5, 0.5);
    await page.locator('.map-ctx-btn[data-ctx-action="new-track"]').tap();
    await page.locator('.map-ctx-btn[data-ctx-action="start-track-g1435"]').tap();

    await expect(page.locator('#touchDrawPill')).toBeVisible();
    await expect(page.locator('#mapCenterTarget')).toBeVisible();

    // Pan slightly and tap the touch pill to add point 2, then finish.
    await page.evaluate(() => map.panBy([90, -40], { animate: false }));
    await page.locator('#touchDrawAddPoint').tap();
    expect(await page.evaluate(() => currentLinePoints.length)).toBe(2);
    await page.locator('.draft-finish-btn').tap();

    await expect.poll(async () => (await plannerState(page)).tracks.length).toBe(1);
    await expect(page.locator('#touchDrawPill')).toBeHidden();
    await expect(page.locator('#mapCenterTarget')).toBeHidden();
  });
});
