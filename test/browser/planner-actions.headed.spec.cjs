// Headed suite for the planner page: each drawing and editing action done with the real mouse and
// keyboard in a visible window, asserting what changed in the project and on screen.
const { test, expect } = require('./fixtures.cjs');
const {
  barButton, clickMap, clickRoute, drag, drawRoute, mapSpot, nodeSpot,
  openPlanner, openTools, placeStation, plannerState, routeSpot, sheet, startRoute, stationSpot,
  waitForPlanner,
} = require('./planner-ui.cjs');

const TOOLS = {
  route: '#toggleTrackDrawing',
  station: '#toggleStationPlacement',
};

test.beforeEach(async ({ page }) => {
  await openPlanner(page);
});

// ─── Tools panel (📝) ───────────────────────────────────────────────────────

test.describe('tools panel', () => {
  test('opens to the left of the pencil button as a horizontal row and closes again', async ({ page }) => {
    await expect(page.locator('#mapActionPanel')).toBeHidden();
    await expect(page.locator('#workBar')).toHaveCount(0);
    await expect(page.locator('#toggleRouteEditing')).toHaveCount(0);
    await expect(page.locator('#toggleElectrificationEditing')).toHaveCount(0);
    await page.locator('#toggleMapActions').click();
    await expect(page.locator('#mapActionPanel')).toBeVisible();
    await expect(page.locator('#workBarActions')).toBeVisible();
    expect(await page.evaluate(() => currentMode)).toBe('drawLine');
    const [panelBox, toggleBox] = await Promise.all([
      page.locator('#mapActionPanel').boundingBox(),
      page.locator('#toggleMapActions').boundingBox(),
    ]);
    expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(toggleBox.x);
    expect(Math.abs((panelBox.y + panelBox.height / 2) - (toggleBox.y + toggleBox.height / 2))).toBeLessThan(8);
    await page.locator('#toggleMapActions').click();
    await expect(page.locator('#mapActionPanel')).toBeHidden();
    expect(await page.evaluate(() => currentMode)).toBe('explore');
  });

  test('with no route yet, pencil enters track drawing and station placement says why it is disabled', async ({ page }) => {
    await openTools(page);
    await expect(page.locator(TOOLS.route)).toBeEnabled();
    await expect(page.locator(TOOLS.route)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(TOOLS.station)).toBeDisabled();
    await expect(page.locator(TOOLS.station)).toHaveAttribute('title', 'Nacrtajte prvo trasu.');
  });

  test('once a route exists, pencil enters edit mode directly and station placement is usable', async ({ page }) => {
    await drawRoute(page);
    await openTools(page);
    expect(await page.evaluate(() => currentMode)).toBe('edit');
    await expect(page.locator('#mapActionPanel')).toBeVisible();
    await expect(page.locator('#workBarActions')).toBeVisible();
    await expect(page.locator(TOOLS.route)).toBeEnabled();
    await expect(page.locator(TOOLS.station)).toBeEnabled();
    await expect(barButton(page, 'done')).toHaveCount(1);
    await expect(barButton(page, 'heights')).toHaveCount(1);
  });

  test('toggling "+ Stanica" switches between station placement and direct editing', async ({ page }) => {
    await drawRoute(page);
    await openTools(page);
    await page.locator(TOOLS.station).click();
    expect(await page.evaluate(() => currentMode)).toBe('placeStation');
    await expect(page.locator(TOOLS.station)).toHaveAttribute('aria-pressed', 'true');
    await page.locator(TOOLS.station).click();
    expect(await page.evaluate(() => currentMode)).toBe('edit');
    await expect(page.locator(TOOLS.station)).toHaveAttribute('aria-pressed', 'false');
  });
});

// ─── New route: inline gauge toggle ─────────────────────────────────────────

test.describe('new route: gauge choice', () => {
  for (const gauge of ['g1000', 'g1435']) {
    test(`picking ${gauge} starts drawing a route of that gauge`, async ({ page }) => {
      await startRoute(page, gauge);
      expect(await page.evaluate(() => currentMode)).toBe('drawLine');
      await expect(barButton(page, `gauge:${gauge}`)).toHaveAttribute('aria-pressed', 'true');
      await clickMap(page, 0.2, 0.5);
      await clickMap(page, 0.5, 0.5);
      await barButton(page, 'finish').click();
      await expect.poll(async () => (await plannerState(page)).tracks.map(track => track.gauge)).toEqual([gauge]);
    });
  }

  test('switching the inline gauge toggle updates the active draft gauge', async ({ page }) => {
    await startRoute(page, 'g1435');
    await clickMap(page, 0.2, 0.5);
    await barButton(page, 'gauge:g1000').click();
    await expect(barButton(page, 'gauge:g1000')).toHaveAttribute('aria-pressed', 'true');
    await expect(barButton(page, 'gauge:g1435')).toHaveAttribute('aria-pressed', 'false');
    await clickMap(page, 0.5, 0.5);
    await barButton(page, 'finish').click();
    await expect.poll(async () => (await plannerState(page)).tracks.map(track => track.gauge)).toEqual(['g1000']);
  });

  test('Esc leaves an empty drawing and collapses the row', async ({ page }) => {
    await startRoute(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('#mapActionPanel')).toBeHidden();
    expect(await page.evaluate(() => currentMode)).toBe('explore');
  });
});

// ─── New route: drawing ─────────────────────────────────────────────────────

test.describe('new route: drawing', () => {
  test('each click places a point and the line follows the pointer to the next one', async ({ page }) => {
    await startRoute(page);
    await clickMap(page, 0.2, 0.5);
    const next = await mapSpot(page, 0.4, 0.55);
    await page.mouse.move(next.x, next.y, { steps: 4 });
    expect(await page.evaluate(() => ({
      points: currentLinePoints.length,
      previewPoints: currentLineLayer ? currentLineLayer.getLatLngs().length : 0,
    }))).toEqual({ points: 1, previewPoints: 2 });
    await page.mouse.click(next.x, next.y);
    expect(await page.evaluate(() => currentLinePoints.length)).toBe(2);
  });

  test('"✓ Završi" in the work bar finishes the route and opens it for editing', async ({ page }) => {
    await startRoute(page);
    await expect(barButton(page, 'finish')).toBeDisabled();
    await clickMap(page, 0.2, 0.5);
    await expect(barButton(page, 'finish')).toBeDisabled();
    await clickMap(page, 0.4, 0.54);
    await clickMap(page, 0.56, 0.5);
    await barButton(page, 'finish').click();
    const state = await plannerState(page);
    expect({ mode: state.mode, tracks: state.tracks.map(track => track.nodes) }).toEqual({ mode: 'edit', tracks: [3] });
    await expect(barButton(page, 'heights')).toBeVisible();
  });

  test('Enter finishes the route', async ({ page }) => {
    await startRoute(page);
    await clickMap(page, 0.2, 0.5);
    await clickMap(page, 0.45, 0.5);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await plannerState(page)).tracks.map(track => track.nodes)).toEqual([2]);
  });

  test('a double-click places the last point and finishes the route', async ({ page }) => {
    await startRoute(page);
    await clickMap(page, 0.2, 0.5);
    await clickMap(page, 0.35, 0.54);
    const last = await mapSpot(page, 0.5, 0.5);
    await page.mouse.dblclick(last.x, last.y);
    await expect.poll(async () => (await plannerState(page)).tracks.map(track => track.nodes)).toEqual([3]);
    expect(await page.evaluate(() => currentMode)).toBe('edit');
  });

  test('"↶ Poništi" in the work bar steps points back and redo button is removed', async ({ page }) => {
    await startRoute(page);
    await expect(barButton(page, 'undo')).toBeDisabled();
    await expect(barButton(page, 'redo')).toHaveCount(0);
    await clickMap(page, 0.2, 0.5);
    await clickMap(page, 0.35, 0.54);
    await clickMap(page, 0.5, 0.5);
    await barButton(page, 'undo').click();
    await barButton(page, 'undo').click();
    const afterUndo = await page.evaluate(() => currentLinePoints.length);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    const afterRedo = await page.evaluate(() => currentLinePoints.length);
    expect({ afterUndo, afterRedo }).toEqual({ afterUndo: 1, afterRedo: 2 });
  });

  test('Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z step points back and forth', async ({ page }) => {
    await startRoute(page);
    await clickMap(page, 0.2, 0.5);
    await clickMap(page, 0.35, 0.54);
    await clickMap(page, 0.5, 0.5);
    await page.keyboard.press('ControlOrMeta+z');
    const afterUndo = await page.evaluate(() => currentLinePoints.length);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    const afterRedo = await page.evaluate(() => currentLinePoints.length);
    expect({ afterUndo, afterRedo }).toEqual({ afterUndo: 2, afterRedo: 3 });
  });

  test('a placed point can be dragged to a new spot', async ({ page }) => {
    await startRoute(page);
    await clickMap(page, 0.2, 0.5);
    const middle = await clickMap(page, 0.35, 0.5);
    await clickMap(page, 0.5, 0.5);
    const before = await page.evaluate(() => currentLinePoints[1].slice());
    await drag(page, middle, { x: middle.x, y: middle.y + 60 });
    const after = await page.evaluate(() => ({ points: currentLinePoints.length, second: currentLinePoints[1].slice() }));
    expect(after.points).toBe(3);
    // Down the screen is south.
    expect(after.second[0]).toBeLessThan(before[0]);
  });

  test('the first Esc pauses drawing and keeps the points; a click carries on', async ({ page }) => {
    await startRoute(page);
    await clickMap(page, 0.2, 0.5);
    await clickMap(page, 0.35, 0.54);
    await page.keyboard.press('Escape');
    const paused = await page.evaluate(() => ({ mode: currentMode, points: currentLinePoints.length, paused: draftPenLifted }));
    await clickMap(page, 0.5, 0.5);
    const resumed = await page.evaluate(() => ({ points: currentLinePoints.length, paused: draftPenLifted }));
    expect({ paused, resumed }).toEqual({
      paused: { mode: 'drawLine', points: 2, paused: true },
      resumed: { points: 3, paused: false },
    });
  });

  test('a second Esc asks; "Nastavi crtati" keeps drawing', async ({ page }) => {
    await startRoute(page);
    await clickMap(page, 0.2, 0.5);
    await clickMap(page, 0.35, 0.54);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('#discardDraftModal')).toBeVisible();
    await expect(page.locator('#discardDraftCancel')).toHaveText('Nastavi crtati');
    await page.locator('#discardDraftCancel').click();
    await expect(page.locator('#discardDraftModal')).toBeHidden();
    expect(await page.evaluate(() => ({ mode: currentMode, points: currentLinePoints.length })))
      .toEqual({ mode: 'drawLine', points: 2 });
  });

  test('a second Esc asks; "Završi trasu" finishes the route', async ({ page }) => {
    await startRoute(page);
    await clickMap(page, 0.2, 0.5);
    await clickMap(page, 0.35, 0.54);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.locator('#discardDraftFinish').click();
    await expect.poll(async () => (await plannerState(page)).tracks.map(track => track.nodes)).toEqual([2]);
  });

  test('a second Esc asks; "Odbaci trasu" throws the points away', async ({ page }) => {
    await startRoute(page);
    await clickMap(page, 0.2, 0.5);
    await clickMap(page, 0.35, 0.54);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('#discardDraftConfirm')).toHaveText('Odbaci trasu');
    await page.locator('#discardDraftConfirm').click();
    const state = await plannerState(page);
    expect({ mode: state.mode, points: state.draftPoints, tracks: state.tracks.length })
      .toEqual({ mode: 'explore', points: 0, tracks: 0 });
    await expect(page.locator('#workBarActions')).toBeHidden();
    await expect(page.locator('#mapActionPanel')).toBeHidden();
  });

  test('"Odustani" in the work bar asks before dropping placed points', async ({ page }) => {
    await startRoute(page);
    await clickMap(page, 0.2, 0.5);
    await barButton(page, 'cancel').click();
    await expect(page.locator('#discardDraftModal')).toBeVisible();
    await page.locator('#discardDraftConfirm').click();
    expect(await page.evaluate(() => ({ mode: currentMode, points: currentLinePoints.length })))
      .toEqual({ mode: 'explore', points: 0 });
  });

  test('"Odustani" with no point placed leaves at once', async ({ page }) => {
    await startRoute(page);
    await barButton(page, 'cancel').click();
    await expect(page.locator('#discardDraftModal')).toBeHidden();
    await expect(page.locator('#workBarActions')).toBeHidden();
    await expect(page.locator('#mapActionPanel')).toBeHidden();
    expect(await page.evaluate(() => currentMode)).toBe('explore');
  });
});

// ─── Joining routes ─────────────────────────────────────────────────────────

test.describe('joining routes', () => {
  // The click that lands ON an existing route reaches that route's invisible hit strip, not the
  // map; the strip used to select the route, so a join only worked beside the line.
  test('ending a new route on an existing one joins them and splits it there; undo takes it back', async ({ page }) => {
    await drawRoute(page, [[0.2, 0.4], [0.6, 0.4]]);
    await startRoute(page);
    await clickMap(page, 0.4, 0.2);
    const onRoute = await routeSpot(page, 0, 0.5);
    await page.mouse.move(onRoute.x, onRoute.y, { steps: 4 });
    await expect.poll(() => page.evaluate(() => Boolean(snapMarker))).toBe(true);
    await page.mouse.click(onRoute.x, onRoute.y);
    // The existing route is split at the shared node; with the new route that is 3. Like any
    // finished route, the joined one opens for editing.
    const joined = await plannerState(page);
    expect({ mode: joined.mode, selected: joined.selected, tracks: joined.tracks.length })
      .toEqual({ mode: 'edit', selected: null, tracks: 3 });
    await barButton(page, 'undo').click();
    expect((await plannerState(page)).tracks.length).toBe(1);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    expect((await plannerState(page)).tracks.length).toBe(3);
  });

  test('starting a new route on an existing one starts it at a junction', async ({ page }) => {
    await drawRoute(page, [[0.2, 0.4], [0.6, 0.4]]);
    await startRoute(page);
    const onRoute = await routeSpot(page, 0, 0.5);
    await page.mouse.click(onRoute.x, onRoute.y);
    expect(await page.evaluate(() => ({
      points: currentLinePoints.length,
      startsAtJunction: drawingStartJunctionTrackId != null,
      selected: selectedObject ? selectedObject.type : null,
    }))).toEqual({ points: 1, startsAtJunction: true, selected: null });
    await clickMap(page, 0.4, 0.2);
    await barButton(page, 'finish').click();
    await expect.poll(async () => (await plannerState(page)).tracks.length).toBe(3);
  });

  test('a route of another gauge is crossed, not joined', async ({ page }) => {
    await drawRoute(page, [[0.2, 0.4], [0.6, 0.4]], { gauge: 'g1000' });
    await startRoute(page, 'g1435');
    await clickMap(page, 0.4, 0.2);
    const onRoute = await routeSpot(page, 0, 0.5);
    await page.mouse.click(onRoute.x, onRoute.y);
    expect(await page.evaluate(() => ({ mode: currentMode, points: currentLinePoints.length })))
      .toEqual({ mode: 'drawLine', points: 2 });
    await clickMap(page, 0.4, 0.6);
    await barButton(page, 'finish').click();
    await expect.poll(async () => (await plannerState(page)).tracks.map(track => track.nodes)).toEqual([2, 3]);
  });

  // A join in the middle of a route splits it in two. Each half must still be what the route was:
  // single track stays single, and the heights drawn on it carry over instead of being solved again.
  test('both halves of a route split by a join keep single track and the drawn heights', async ({ page }) => {
    await drawRoute(page, [[0.2, 0.4], [0.6, 0.4]]);
    const result = await page.evaluate(() => {
      const route = project.tracks[0];
      route.trackCount = 1;
      route.trackArrangement = 'single';
      // A drawn profile: 120 m down to a pinned 100 m at a quarter, up to 140 m.
      const lengthM = trackVertexChainages(route).at(-1);
      route.verticalProfile = {
        stepM: lengthM / 4,
        pvis: [
          { dM: 0, elevAslM: 120 },
          { dM: lengthM / 4, elevAslM: 100, locked: true },
          { dM: lengthM, elevAslM: 140 },
        ],
        elevAslM: [120, 100, 340 / 3, 380 / 3, 140],
      };
      const [pinLat, pinLng] = latLngAtChainage(route, lengthM / 4);
      route._elevationEdits = [{ lat: pinLat, lng: pinLng, elevAslM: 100 }];
      const [midLat, midLng] = latLngAtChainage(route, lengthM / 2);
      const { split } = connectToTrack(route.id, midLat, midLng);
      const halves = [split.trackA, split.trackB];
      return {
        topology: halves.map(track => [track.trackCount, track.trackArrangement]),
        pins: halves.map(track => track._elevationEdits?.length ?? null),
        profileNodes: halves.map(track => track._profileGeoAnchors?.map(anchor => Math.round(anchor.elevAslM)) ?? null),
      };
    });
    expect(result).toEqual({
      topology: [[1, 'single'], [1, 'single']],
      pins: [1, 0],
      // The split falls mid-route, where the profile stood at 113 m.
      profileNodes: [[120, 100, 113], [113, 140]],
    });
  });
});

// ─── Editing the network (✎ Uredi mrežu) ────────────────────────────────────

// "✎ Uredi mrežu", then a click that picks the route to work on.
async function startEditing(page, spots) {
  await drawRoute(page, spots);
  await openTools(page);
  await expect(barButton(page, 'heights')).toBeVisible();
  await clickRoute(page, 0, 0.3);
  await expect.poll(() => page.evaluate(() => routeEditFocusTrack === project.tracks[0])).toBe(true);
}

test.describe('editing the network', () => {
  test('"✎ Uredi mrežu" opens editing; a click on a route picks it and adds nothing', async ({ page }) => {
    await startEditing(page);
    expect(await page.evaluate(() => ({ mode: currentMode, focused: routeEditFocusTrack === project.tracks[0] })))
      .toEqual({ mode: 'edit', focused: true });
    expect((await plannerState(page)).tracks[0].nodes).toBe(3);
    await expect(page.locator('.vertex-handle')).not.toHaveCount(0);
  });

  // Looking at a route must never change it: clicking a route picks it and
  // shows the Node | Station icon menu rather than mutating the route silently.
  test('the first click on another route switches to it without adding a node', async ({ page }) => {
    await drawRoute(page, [[0.2, 0.3], [0.6, 0.3]]);
    await drawRoute(page, [[0.2, 0.55], [0.6, 0.55]]);
    await openTools(page);
    await clickRoute(page, 0, 0.5);
    await clickRoute(page, 1, 0.5);
    expect(await page.evaluate(() => ({
      focusedSecond: routeEditFocusTrack === project.tracks[1],
      nodes: project.tracks.map(track => track.latlngs.length),
    }))).toEqual({ focusedSecond: true, nodes: [2, 2] });
    await expect(page.locator('.vertex-midpoint-handle')).toHaveCount(0);
    await expect(page.locator('.map-ctx-btn[data-ctx-action="add-node"]')).toBeVisible();
    await expect(page.locator('.map-ctx-btn[data-ctx-action="add-station"]')).toBeVisible();
    await page.locator('.map-ctx-btn[data-ctx-action="add-node"]').click();
    await expect.poll(async () => (await plannerState(page)).tracks[1].nodes).toBe(3);
  });

  test('dragging a node moves it, as one step that undo takes back', async ({ page }) => {
    await startEditing(page);
    const before = await page.evaluate(() => project.tracks[0].latlngs[1].slice());
    const node = await nodeSpot(page, 0, 1);
    await drag(page, node, { x: node.x, y: node.y + 50 });
    const moved = await page.evaluate(() => project.tracks[0].latlngs[1].slice());
    expect(moved[0]).toBeLessThan(before[0]);
    await page.keyboard.press('ControlOrMeta+z');
    expect(await page.evaluate(() => project.tracks[0].latlngs[1].slice())).toEqual(before);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    expect(await page.evaluate(() => project.tracks[0].latlngs[1].slice())).toEqual(moved);
  });

  test('clicking a route in edit mode shows Node | Station icons and no midpoint "+" handles', async ({ page }) => {
    await startEditing(page);
    await expect(page.locator('.vertex-midpoint-handle')).toHaveCount(0);
    await clickRoute(page, 0, 0.25);
    await expect(page.locator('.map-ctx-btn[data-ctx-action="add-node"]')).toBeVisible();
    await expect(page.locator('.map-ctx-btn[data-ctx-action="add-station"]')).toBeVisible();
    await page.locator('.map-ctx-btn[data-ctx-action="add-node"]').click();
    expect((await plannerState(page)).tracks[0].nodes).toBe(4);
    await expect(page.locator('.vertex-handle.is-selected')).toHaveCount(0);
    await expect(page.locator('.vertex-handle.vertex-handle-fresh')).toHaveCount(0);
  });

  test('a click selects a node; "Ukloni čvor" removes it', async ({ page }) => {
    await startEditing(page);
    const node = await nodeSpot(page, 0, 1);
    await page.mouse.click(node.x, node.y);
    await expect(barButton(page, 'remove-node')).toBeEnabled();
    await barButton(page, 'remove-node').click();
    expect((await plannerState(page)).tracks[0].nodes).toBe(2);
    await expect(barButton(page, 'remove-node')).toHaveCount(0);
  });

  test('Delete removes the selected node, and undo puts it back', async ({ page }) => {
    await startEditing(page);
    const node = await nodeSpot(page, 0, 1);
    await page.mouse.click(node.x, node.y);
    await expect(page.locator('.vertex-handle.is-selected')).toHaveCount(1);
    await page.keyboard.press('Delete');
    expect((await plannerState(page)).tracks[0].nodes).toBe(2);
    await barButton(page, 'undo').click();
    expect((await plannerState(page)).tracks[0].nodes).toBe(3);
  });

  test('a junction node can be selected but not removed, and the button says why', async ({ page }) => {
    await drawRoute(page, [[0.2, 0.4], [0.6, 0.4]]);
    await startRoute(page);
    await clickMap(page, 0.4, 0.2);
    const onRoute = await routeSpot(page, 0, 0.5);
    await page.mouse.click(onRoute.x, onRoute.y);
    await expect.poll(async () => (await plannerState(page)).tracks.length).toBe(3);
    // Joining opens editing; the junction is where the click landed.
    await page.mouse.click(onRoute.x, onRoute.y);
    await expect(barButton(page, 'remove-node')).toBeDisabled();
    expect(await barButton(page, 'remove-node').getAttribute('title')).not.toBe('');
    await page.keyboard.press('Delete');
    expect((await plannerState(page)).tracks.length).toBe(3);
  });

  // A toast can sit over the route; the click is for the node under it.
  test('a toast does not take a click meant for the node under it', async ({ page }) => {
    await startEditing(page);
    const node = await nodeSpot(page, 0, 1);
    await page.evaluate(({ x, y }) => {
      setStatusMessage('Obavijest preko čvora');
      const toast = document.querySelector('.toast:last-child');
      toast.id = 'toastOverNode';
      toast.style.animation = 'none';
      // The container's transform would make it the frame of a fixed child.
      toast.parentElement.style.transform = 'none';
      toast.style.position = 'fixed';
      const box = toast.getBoundingClientRect();   // measured once it has its own width
      toast.style.left = `${x - box.width / 2}px`;
      toast.style.top = `${y - box.height / 2}px`;
    }, node);
    // The toast really lies over the node.
    expect(await page.evaluate(({ x, y }) => {
      const box = document.getElementById('toastOverNode').getBoundingClientRect();
      return x > box.left && x < box.right && y > box.top && y < box.bottom;
    }, node)).toBe(true);
    await page.mouse.click(node.x, node.y);
    await expect(barButton(page, 'remove-node')).toBeVisible();
  });

  test('dragging a node onto its neighbour merges the two', async ({ page }) => {
    await startEditing(page);
    const from = await nodeSpot(page, 0, 1);
    const onto = await nodeSpot(page, 0, 2);
    await drag(page, from, onto, 12);
    await expect.poll(async () => (await plannerState(page)).tracks[0].nodes).toBe(2);
  });

  test('a click on a free end opens its menu so Extend carries the route on; finishing adds the new points to it', async ({ page }) => {
    await startEditing(page);
    await expect(page.locator('.vertex-handle-extend')).toHaveCount(0);
    const end = await nodeSpot(page, 0, 2);
    await page.mouse.click(end.x, end.y);
    await page.locator('.map-ctx-btn[data-ctx-action="extend-track"]').click();
    await expect(barButton(page, 'gauge:g1435')).toBeDisabled();
    await clickMap(page, 0.7, 0.3);
    await barButton(page, 'finish').click();
    await expect.poll(async () => (await plannerState(page)).tracks.map(track => track.nodes)).toEqual([4]);
    expect(await page.evaluate(() => currentMode)).toBe('edit');
  });

  test('carrying a route on and cancelling returns to editing with nothing changed', async ({ page }) => {
    await startEditing(page);
    const end = await nodeSpot(page, 0, 2);
    await page.mouse.click(end.x, end.y);
    await page.locator('.map-ctx-btn[data-ctx-action="extend-track"]').click();
    await barButton(page, 'cancel').click();
    await expect(page.locator('#discardDraftModal')).toBeHidden();
    const state = await plannerState(page);
    expect({ mode: state.mode, nodes: state.tracks.map(track => track.nodes) }).toEqual({ mode: 'edit', nodes: [3] });
  });

  for (const [how, leave] of [
    ['"✓ Gotovo" in the work bar', page => barButton(page, 'done').click()],
    ['Esc', page => page.keyboard.press('Escape')],
  ]) {
    test(`${how} ends editing`, async ({ page }) => {
      await startEditing(page);
      await leave(page);
      await expect(page.locator('#workBarActions')).toBeHidden();
      await expect(page.locator('#mapActionPanel')).toBeHidden();
      expect(await page.evaluate(() => currentMode)).toBe('explore');
      await expect(page.locator('.vertex-midpoint-handle')).toHaveCount(0);
      await expect(page.locator('.vertex-handle.vertex-handle-direct')).not.toHaveCount(0);
    });
  }
});

// ─── Electrification (⚡) ───────────────────────────────────────────────────

test.describe('electrification', () => {
  async function startElectrification(page) {
    await drawRoute(page, [[0.36, 0.42], [0.52, 0.47], [0.7, 0.42]]);
    await clickRoute(page, 0, 0.25);
    const electrifyBtn = sheet(page).locator('.sel-popup-btn-electrify');
    await expect(electrifyBtn).toBeVisible();
    await electrifyBtn.click();
    await expect(barButton(page, 'electrification:contact_line')).toBeVisible();
    await expect(page.locator('#mapActionPanel')).toBeVisible();
  }

  test('newly drawn 1435 mm tracks default to overhead electrification', async ({ page }) => {
    await drawRoute(page, [[0.36, 0.42], [0.52, 0.47]], { gauge: 'g1435' });
    expect(await page.evaluate(() => project.tracks[0].electrified)).toBe('contact_line');
  });

  test('the state chosen in the work bar is applied to the section that is clicked', async ({ page }) => {
    await startElectrification(page);
    await barButton(page, 'electrification:no').click();
    await expect(barButton(page, 'electrification:no')).toHaveAttribute('aria-pressed', 'true');
    await expect(barButton(page, 'electrification:contact_line')).toHaveAttribute('aria-pressed', 'false');
    await page.locator('path.track-electrification-segment').first().click();
    await expect.poll(() => page.evaluate(() => (project.tracks[0].electrificationSegments || []).length)).toBeGreaterThan(0);
  });

  test('two node clicks apply the state to the whole range between them', async ({ page }) => {
    await startElectrification(page);
    await barButton(page, 'electrification:no').click();
    const nodes = page.locator('path.track-electrification-node');
    await nodes.first().click();
    await expect.poll(() => page.evaluate(() => trackElectrificationEditor?.rangeStartIndex)).toBe(0);
    await nodes.last().click();
    await expect.poll(() => page.evaluate(() => (project.tracks[0].electrificationSegments || [])
      .map(segment => segment.electrified))).toEqual(['no']);
  });

  test('"✓ Gotovo" in the work bar ends it; the route panel holds no second finish', async ({ page }) => {
    await startElectrification(page);
    await expect(sheet(page).locator('[data-electrification-choice], [data-electrification-done]')).toHaveCount(0);
    await expect(page.locator('#workBarActions')).toBeVisible();
    await barButton(page, 'done').click();
    await expect(page.locator('#workBarActions')).toBeHidden();
    await expect(page.locator('#mapActionPanel')).toBeHidden();
    await expect(page.locator('path.track-electrification-segment')).toHaveCount(0);
  });
});

// ─── Heights in the profile under the map ───────────────────────────────────

// Where the strip's canvas and its nodes are, once it has drawn the route.
async function profileHandles(page) {
  await expect(page.locator('#elevationDock')).toBeVisible();
  await expect(page.locator('#elevationDock')).not.toHaveClass(/is-loading/);
  await expect.poll(() => page.evaluate(() => elevationDockStrip?.getHandles().length || 0)).toBeGreaterThan(1);
  const canvas = await page.locator('#elevationDock .elevation-dock-canvas-host canvas').boundingBox();
  const handles = await page.evaluate(() => elevationDockStrip.getHandles());
  return { canvas, handles };
}
const pvis = page => page.evaluate(() => project.tracks[0].verticalProfile.pvis
  .map(pvi => ({ dM: pvi.dM, elevAslM: pvi.elevAslM, locked: !!pvi.locked })));
const anyPinned = async page => (await pvis(page)).some(pvi => pvi.locked);
const lastHandle = handles => handles.reduce((a, b) => (b.dM > a.dM ? b : a));
const raise = (page, canvas, spot, dy = 50) => drag(
  page,
  { x: canvas.x + spot.x, y: canvas.y + spot.y },
  { x: canvas.x + spot.x, y: canvas.y + spot.y - dy },
  10,
);

test.describe('height profile', () => {
  // A route being edited shows its heights in the strip above the work bar.
  async function editHeights(page) {
    await drawRoute(page, [[0.36, 0.3], [0.7, 0.3]], { leaveEdit: false });
    return profileHandles(page);
  }

  test('editing a route shows its height strip; "Visine" hides and shows it', async ({ page }) => {
    await editHeights(page);
    await expect(barButton(page, 'heights')).toHaveAttribute('aria-pressed', 'true');
    await barButton(page, 'heights').click();
    await expect(page.locator('#elevationDock')).toBeHidden();
    await expect(barButton(page, 'heights')).toHaveAttribute('aria-pressed', 'false');
    await barButton(page, 'heights').click();
    await expect(page.locator('#elevationDock')).toBeVisible();
  });

  // A failed terrain request used to leave the strip spinning for good.
  test('a profile that cannot be computed says so, and the next change to the route tries again', async ({ page }) => {
    let terrainUp = false;
    await page.route('**/api/terrain/profile', route => (terrainUp ? route.fallback() : route.abort()));
    await drawRoute(page, [[0.36, 0.3], [0.7, 0.3]], { leaveEdit: false });
    await expect(page.locator('#elevationDock')).toHaveClass(/is-failed/);
    await expect(page.locator('#elevationDock .elevation-dock-failed-text')).toBeVisible();
    await expect(page.locator('#elevationDock .elevation-dock-loading-spinner')).toBeHidden();
    terrainUp = true;
    await page.locator('.vertex-midpoint-handle').first().click();
    await profileHandles(page);
    await expect(page.locator('#elevationDock')).not.toHaveClass(/is-failed/);
  });

  test('dragging a node up raises the route there and pins it', async ({ page }) => {
    const { canvas, handles } = await editHeights(page);
    const end = lastHandle(handles);
    const before = (await pvis(page)).find(pvi => Math.abs(pvi.dM - end.dM) < 1).elevAslM;
    await raise(page, canvas, end);
    await expect.poll(async () => {
      const moved = (await pvis(page)).find(pvi => Math.abs(pvi.dM - end.dM) < 1);
      return moved.locked && moved.elevAslM > before + 2;
    }).toBe(true);
    await expect(page.locator('.elevation-dock-reset')).toBeVisible();
  });

  test('a click on the route line adds a node there', async ({ page }) => {
    const { canvas, handles } = await editHeights(page);
    const sorted = [...handles].sort((a, b) => a.x - b.x);
    const x = (sorted[0].x + sorted[1].x) / 2;
    const y = (sorted[0].y + sorted[1].y) / 2;
    const before = (await pvis(page)).length;
    await page.mouse.click(canvas.x + x, canvas.y + y);
    await expect.poll(async () => (await pvis(page)).length).toBe(before + 1);
  });

  // One history: map and height edits come back in the order they were made, with the one ↶.
  test('a height edit and a map edit are undone and redone in order with the same buttons', async ({ page }) => {
    const { canvas, handles } = await editHeights(page);
    await raise(page, canvas, lastHandle(handles));
    await expect.poll(() => anyPinned(page)).toBe(true);
    await page.locator('.vertex-midpoint-handle').first().click();
    expect((await plannerState(page)).tracks[0].nodes).toBe(3);
    await barButton(page, 'undo').click();
    expect((await plannerState(page)).tracks[0].nodes).toBe(2);
    expect(await anyPinned(page)).toBe(true);
    await barButton(page, 'undo').click();
    await expect.poll(() => anyPinned(page)).toBe(false);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(() => anyPinned(page)).toBe(true);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    expect((await plannerState(page)).tracks[0].nodes).toBe(3);
  });

  test('"⟲ Vrati automatski profil" drops the pinned heights, and undo brings them back', async ({ page }) => {
    const { canvas, handles } = await editHeights(page);
    await raise(page, canvas, lastHandle(handles));
    await expect(page.locator('.elevation-dock-reset')).toBeVisible();
    await expect(page.locator('.elevation-dock-reset')).toHaveText('⟲ Vrati automatski profil');
    await page.locator('.elevation-dock-reset').click();
    await expect.poll(() => anyPinned(page)).toBe(false);
    // With nothing pinned there is nothing to join straight; the automatic profile stays on offer
    // (it is also how a saved track gets today's crossing and bridge rules).
    await expect(page.locator('.elevation-dock-recompute')).toBeHidden();
    await expect(page.locator('.elevation-dock-reset')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => anyPinned(page)).toBe(true);
  });

  // Outside editing the strip is for looking: nothing can be dragged, and "Uredi visine" opens
  // editing on that route.
  test('a selected route\'s strip changes nothing on a drag; "✎ Uredi visine" opens editing', async ({ page }) => {
    await drawRoute(page, [[0.36, 0.3], [0.7, 0.3]]);
    await clickRoute(page, 0);
    const { canvas, handles } = await profileHandles(page);
    const before = await pvis(page);
    await raise(page, canvas, lastHandle(handles));
    expect(await pvis(page)).toEqual(before);
    await expect(page.locator('.elevation-dock-reset')).toBeHidden();
    await page.locator('.elevation-dock-edit').click();
    expect(await page.evaluate(() => ({ mode: currentMode, focused: routeEditFocusTrack === project.tracks[0] })))
      .toEqual({ mode: 'edit', focused: true });
    await expect(page.locator('.elevation-dock-edit')).toBeHidden();
    const editing = await profileHandles(page);
    await raise(page, editing.canvas, lastHandle(editing.handles));
    await expect.poll(() => anyPinned(page)).toBe(true);
  });

  test('⚙ opens the snap settings', async ({ page }) => {
    await editHeights(page);
    await page.locator('.elevation-dock-settings-btn').click();
    await expect(page.locator('.elevation-dock-settings')).toBeVisible();
  });

  test('"📋 Objekti" opens the list of structures', async ({ page }) => {
    await editHeights(page);
    await page.locator('.elevation-dock-objects').click();
    const panel = page.locator('#civilObjectsPanel');
    await expect(panel).toBeVisible();
    await expect(panel.locator('#civilObjectsContent')).not.toBeEmpty();
    await expect(panel.locator('#copyCivilObjectsLink')).toHaveAttribute('aria-disabled', 'true');
  });

  // The 3D view opens only when asked for; the strip appears on every edit.
  test('3D pregled stays closed until its button is pressed', async ({ page }) => {
    await editHeights(page);
    await expect(page.locator('#openReliefPreview')).toBeEnabled();
    await expect(page.locator('.relief-preview-panel')).toHaveCount(0);
  });

  // Zagreb's 3D viewers are its city map (45.62–46.02° N), then the relief viewer for the rest of
  // Croatia. A route in Split is past the city map and opens in the relief viewer.
  test('a route in Split, past the city map, keeps 3D pregled and opens in "Reljef u 3D"', async ({ page }) => {
    await page.evaluate(() => map.setView([43.51, 16.44], map.getZoom(), { animate: false }));
    await editHeights(page);
    const lats = await page.evaluate(() => project.tracks.at(-1).latlngs.map(point => point[0]));
    expect(Math.max(...lats)).toBeLessThan(45.62);
    await expect(page.locator('#openReliefPreview')).toBeEnabled();
    expect(await page.evaluate(() => ReliefViewerLink.pickViewer(CITY_CONFIG.proposalViewers,
      ReliefViewerLink.projectPoints(project))?.id)).toBe('hr-reljef');
    await expect(page.locator('#openReliefViewer')).toHaveText('Reljef u 3D');
  });

  // A city with no 3D viewer set up (here Zagreb's config served with an empty list): both 3D
  // buttons are greyed, not hidden, and say where else to look in 3D.
  test('with no 3D viewer set up, both 3D buttons are greyed and point to Vidi and U kabinu', async ({ page }) => {
    await page.route('**/city-config.generated.js*', async route => {
      const response = await route.fetch();
      // The resolved list at the top level, not the city's ids under providers.
      const body = (await response.text()).replace(/\n {2}"proposalViewers": \[[\s\S]*?\n {2}\]/, '\n  "proposalViewers": []');
      await route.fulfill({ response, body });
    });
    await page.reload({ waitUntil: 'load' });
    await waitForPlanner(page);
    expect(await page.evaluate(() => CITY_CONFIG.proposalViewers)).toEqual([]);
    await editHeights(page);
    const preview = page.locator('#openReliefPreview');
    await expect(preview).toBeDisabled();
    await expect(preview).toHaveAttribute('title', /nije postavljen 3D preglednik.*„Vidi” na stanici ili „U kabinu” na vlaku/);
    const viewerButton = page.locator('#openReliefViewer');
    await expect(viewerButton).toHaveText('3D preglednik');
    await expect(viewerButton).toBeDisabled();
    await expect(viewerButton).toHaveAttribute('title', /nije postavljen 3D preglednik/);
    await expect(viewerButton).not.toHaveClass(/capability-unavailable/);
    await expect(page.locator('.relief-preview-panel')).toHaveCount(0);
  });

  // A city far from any viewer, without the planner's own 3D (Station3D) either, as a new
  // deployment starts: the 3D buttons are still there, greyed, and point to nothing that is missing.
  test('a city with neither a 3D viewer nor Station3D still shows both 3D buttons greyed', async ({ page }) => {
    await page.route('**/city-config.generated.js*', async route => {
      const response = await route.fetch();
      const body = (await response.text())
        .replace(/\n {2}"proposalViewers": \[[\s\S]*?\n {2}\]/, '\n  "proposalViewers": []')
        .replace('\n    "station3d": true,', '\n    "station3d": false,');
      await route.fulfill({ response, body });
    });
    await page.reload({ waitUntil: 'load' });
    await waitForPlanner(page);
    expect(await page.evaluate(() => [CITY_CONFIG.proposalViewers, CAPABILITIES.station3d])).toEqual([[], false]);
    await editHeights(page);
    for (const id of ['#openReliefPreview', '#openReliefViewer']) {
      const button = page.locator(id);
      await expect(button).toBeVisible();
      await expect(button).toBeDisabled();
      await expect(button).toHaveAttribute('title', 'Za ovo područje nije postavljen 3D preglednik.');
    }
  });
});

// ─── Selecting a node or a station in the height strip ──────────────────────

// A tap on a node or a platform selects it: a guide line in the strip, a ring on the map, and the
// inspector above the strip, whose ± move it 0,1 m (Shift 0,5 m). One selection at a time.
test.describe('selecting in the height profile', () => {
  const inspector = page => page.locator('#elevationDock .elevation-dock-inspector');
  const tap = (page, canvas, spot) => page.mouse.click(canvas.x + spot.x, canvas.y + spot.y);
  const nodeHeight = (page, dM) => page.evaluate(d => project.tracks[0].verticalProfile.pvis
    .find(pvi => Math.abs(pvi.dM - d) < 1)?.elevAslM, dM);
  const decimetre = value => Math.round(value * 10) / 10;
  const stripSelection = page => page.evaluate(() => elevationDockStrip?.getSelection() || null);
  async function editHeights(page) {
    await drawRoute(page, [[0.36, 0.3], [0.7, 0.3]], { leaveEdit: false });
    return profileHandles(page);
  }

  test('a tapped node shows its ground and height; ± step it, Shift steps 0,5 m, ↶ steps back', async ({ page }) => {
    const { canvas, handles } = await editHeights(page);
    const end = lastHandle(handles);
    await tap(page, canvas, end);
    await expect(inspector(page)).toBeVisible();
    await expect(inspector(page).locator('.profile-inspector-title')).toHaveText(/^Visinski čvor · \d+\+\d{3}$/);
    await expect(inspector(page).locator('.profile-inspector-facts')).toContainText('Teren');
    // A route end cannot be removed, so its removal is shown but unusable.
    await expect(inspector(page).locator('.profile-inspector-remove')).toBeDisabled();
    expect(await page.evaluate(() => Boolean(profileSelectionMarker))).toBe(true);

    const start = await nodeHeight(page, end.dM);
    const up = decimetre(start + 0.1);
    await inspector(page).locator('[data-step="1"]').click();
    await expect.poll(() => nodeHeight(page, end.dM)).toBeCloseTo(up, 2);
    await expect(inspector(page).locator('.profile-inspector-value')).toHaveValue(up.toFixed(1).replace('.', ','));
    await inspector(page).locator('[data-step="1"]').click({ modifiers: ['Shift'] });
    await expect.poll(() => nodeHeight(page, end.dM)).toBeCloseTo(decimetre(up + 0.5), 2);
    await inspector(page).locator('[data-step="-1"]').click();
    await expect.poll(() => nodeHeight(page, end.dM)).toBeCloseTo(decimetre(up + 0.4), 2);

    await barButton(page, 'undo').click();
    await expect.poll(() => nodeHeight(page, end.dM)).toBeCloseTo(decimetre(up + 0.5), 2);
    await barButton(page, 'undo').click();
    await expect.poll(() => nodeHeight(page, end.dM)).toBeCloseTo(up, 2);

    // Leaving editing lets go of the selection.
    await barButton(page, 'done').click();
    await expect(inspector(page)).toBeHidden();
    expect(await page.evaluate(() => Boolean(profileSelectionMarker))).toBe(false);
  });

  test('crossing clearance follows an edited height and undo on the same canvas', async ({ page }) => {
    await page.route('**/api/roads?*', async route => {
      const [lat, lon] = await page.evaluate(() => {
        const track = project.tracks[0];
        return latLngAtChainage(track, trackVertexChainages(track).at(-1) / 2);
      });
      await route.fulfill({ json: { features: [{
        properties: { osm_id: 1, highway: 'motorway', name: 'Test A' },
        geometry: { type: 'LineString', coordinates: [[lon, lat - 0.01], [lon, lat + 0.01]] },
      }] } });
    });
    const { canvas, handles } = await editHeights(page);
    const crossing = await page.evaluate(() => trackClearanceStatus(project.tracks[0])
      .find(c => c.label.includes('Test A')).dMs[0]);
    const node = handles.reduce((a, b) => Math.abs(a.dM - crossing) < Math.abs(b.dM - crossing) ? a : b);
    // Read the actual text drawn at the crossing, independently of the solver result.
    const readout = () => page.evaluate(dM => {
      const ctx = document.querySelector('.sel-profile-canvas').getContext('2d');
      const original = ctx.fillText;
      let text = '';
      try {
        ctx.fillText = function (row, ...args) {
          if (row.includes('Test A')) text = row;
          return original.call(this, row, ...args);
        };
        elevationDockStrip.setMapCursor(null);
        elevationDockStrip.setMapCursor(dM);
      } finally { ctx.fillText = original; }
      return text;
    }, crossing);
    const before = await readout();
    expect(before).toMatch(/Test A/);
    expect(before).not.toContain('⚠');
    await tap(page, canvas, node);
    const field = inspector(page).locator('.profile-inspector-value');
    await field.fill('100');
    await field.press('Enter');
    await expect.poll(readout).toContain('⚠');
    await barButton(page, 'undo').click();
    await expect.poll(readout).toBe(before);
  });

  test('automatic profile retries missing roads and subdivides capped responses', async ({ page }) => {
    let offline = true, truncated = false, retried = 0;
    await page.route('**/api/roads?*', route => {
      if (offline) return route.fulfill({ status: 503, body: '' });
      const capped = !truncated;
      truncated = true;
      retried++;
      return route.fulfill({ json: { features: [], metadata: { truncated: capped } } });
    });
    await editHeights(page);
    const title = page.locator('.elevation-dock-title');
    await expect(title).toContainText('⚠');
    await page.waitForFunction(() => !project.tracks[0]._clearanceEvidenceLoad);
    offline = false;
    await page.locator('.elevation-dock-reset').click();
    await expect(title).not.toContainText('⚠');
    expect(retried).toBeGreaterThanOrEqual(3);
  });

  test('a typed height is set with Enter; Esc drops what was typed', async ({ page }) => {
    const { canvas, handles } = await editHeights(page);
    const end = lastHandle(handles);
    await tap(page, canvas, end);
    const field = inspector(page).locator('.profile-inspector-value');
    await field.fill('105,3');
    await field.press('Enter');
    await expect.poll(() => nodeHeight(page, end.dM)).toBeCloseTo(105.3, 2);
    await field.fill('1');
    await field.press('Escape');
    await expect(field).toHaveValue('105,3');
    expect(await nodeHeight(page, end.dM)).toBeCloseTo(105.3, 2);
  });

  test('a station\'s platform is selected whole and moves as one level', async ({ page }) => {
    await drawRoute(page, [[0.36, 0.3], [0.7, 0.3]]);
    await page.evaluate(async () => {
      const track = project.tracks[0];
      const [lat, lng] = latLngAtChainage(track, trackVertexChainages(track).at(-1) * 0.5);
      await handleStationClick({ latlng: L.latLng(lat, lng) }, 'normal');
    });
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(1);
    await clickRoute(page, 0, 0.25);
    // "✎ Uredi visine" opens editing with the strip enlarged.
    await page.locator('.elevation-dock-edit').click();
    await expect(page.locator('#elevationDock')).toHaveClass(/is-expanded/);
    const { canvas } = await profileHandles(page);
    const platform = () => page.evaluate(() => {
      const track = project.tracks[0];
      const station = project.stations[0];
      const dM = trackChainageAtLatLng(track, station.latlng[0], station.latlng[1]);
      return window.__verticalProfile.elevAtChainage(track.verticalProfile, dM);
    });
    const bar = await page.evaluate(() => elevationDockStrip.getStationBars()[0]);
    await tap(page, canvas, bar);
    await expect(inspector(page)).toBeVisible();
    await expect(inspector(page).locator('.profile-inspector-title')).not.toContainText('Visinski čvor');
    await expect(inspector(page).locator('.profile-inspector-title')).toHaveText(/ · \d+\+\d{3}$/);
    await expect(inspector(page).locator('.profile-inspector-remove')).toBeHidden();
    expect((await stripSelection(page)).kind).toBe('station');
    const start = (await stripSelection(page)).elevAslM;
    await inspector(page).locator('[data-step="1"]').click();
    await expect.poll(platform).toBeCloseTo(decimetre(start + 0.1), 1);
    expect((await stripSelection(page)).kind).toBe('station');
  });

  test('"Ukloni visinski čvor" and Delete remove the selected node', async ({ page }) => {
    const { canvas, handles } = await editHeights(page);
    const before = (await pvis(page)).length;
    const addAndSelectMiddleNode = async () => {
      const sorted = [...handles].sort((a, b) => a.x - b.x);
      await page.mouse.click(canvas.x + (sorted[0].x + sorted[1].x) / 2, canvas.y + (sorted[0].y + sorted[1].y) / 2);
      await expect.poll(async () => (await pvis(page)).length).toBe(before + 1);
      const now = await page.evaluate(() => elevationDockStrip.getHandles());
      const ends = [Math.min(...now.map(h => h.dM)), Math.max(...now.map(h => h.dM))];
      await tap(page, canvas, now.find(h => !ends.includes(h.dM)));
      await expect(inspector(page).locator('.profile-inspector-remove')).toBeEnabled();
    };
    await addAndSelectMiddleNode();
    await inspector(page).locator('.profile-inspector-remove').click();
    await expect.poll(async () => (await pvis(page)).length).toBe(before);
    await expect(inspector(page)).toBeHidden();

    await addAndSelectMiddleNode();
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await pvis(page)).length).toBe(before);
    expect((await plannerState(page)).tracks[0].nodes).toBe(2);
  });

  test('selecting on the map lets go of the strip\'s selection, and the other way round', async ({ page }) => {
    // A middle node to select on the map: a click on a route's free end continues the route.
    await drawRoute(page, [[0.36, 0.3], [0.53, 0.3], [0.7, 0.3]], { leaveEdit: false });
    const { canvas, handles } = await profileHandles(page);
    await tap(page, canvas, lastHandle(handles));
    await expect(inspector(page)).toBeVisible();
    const middle = await nodeSpot(page, 0, 1);
    await page.mouse.click(middle.x, middle.y);
    await expect(page.locator('.vertex-handle.is-selected')).toHaveCount(1);
    await expect(inspector(page)).toBeHidden();
    expect(await stripSelection(page)).toBeNull();
    // The selected node's longer hint makes the work bar taller, which lifts the strip.
    const lifted = await profileHandles(page);
    await tap(page, lifted.canvas, lastHandle(lifted.handles));
    await expect(inspector(page)).toBeVisible();
    await expect(page.locator('.vertex-handle.is-selected')).toHaveCount(0);
  });

  test('⤢ enlarges the strip and shrinks it back', async ({ page }) => {
    await editHeights(page);
    const height = () => page.locator('#elevationDock .elevation-dock-canvas-host canvas').evaluate(canvas => canvas.clientHeight);
    const small = await height();
    const expand = page.locator('.elevation-dock-expand');
    await expand.click();
    await expect(expand).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(height).toBeGreaterThan(small + 80);
    await expand.click();
    await expect(expand).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(height).toBe(small);
  });
});

// ─── On a phone (touch, centre target) ──────────────────────────────────────

// ─── Popups and removal ─────────────────────────────────────────────────────

// The × of a popup sits in its top-right corner (`fromRight` px at most from its right edge), and
// nothing lies over it. Polled, since a panel may still be filling in when it first shows; a
// failure names what lies over the ×.
async function expectCloseTopRight(popup, fromRight = 40) {
  const closeButton = popup.locator('.popup-header .popup-close');
  const [box, close] = await Promise.all([popup.boundingBox(), closeButton.boundingBox()]);
  expect(box.x + box.width - (close.x + close.width)).toBeLessThan(fromRight);
  expect(close.y - box.y).toBeLessThan(40);
  await expect.poll(() => closeButton.evaluate((button) => {
    const box = button.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return hit === button ? 'the ×' : `${hit?.tagName}.${hit?.className} (× at ${Math.round(box.x)},${Math.round(box.y)})`;
  })).toBe('the ×');
}

test.describe('popups and removal', () => {
  // The panel is drawn again when the route's data arrives. What did not change stays the same
  // element, so a click on – or × at that moment is not lost (a whole new panel swallowed it).
  test('the route panel keeps its buttons while the route\'s height profile arrives', async ({ page }) => {
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route('**/api/terrain/profile', async route => { await held; await route.fallback(); });
    await drawRoute(page);
    await clickRoute(page, 0, 0.3);
    const panel = sheet(page);
    await expect(panel).toContainText('Računa se…');
    const close = await panel.locator('.popup-close').elementHandle();
    release();
    await expect(panel).toContainText('Na terenu');
    expect(await close.evaluate(button => button.isConnected)).toBe(true);
  });

  test('the route panel has only × at the top right, no minimise chip, and no "Zatvori" among its actions', async ({ page }) => {
    await drawRoute(page);
    await clickRoute(page, 0, 0.3);
    const panel = sheet(page);
    await expect(panel).toBeVisible();
    await expectCloseTopRight(panel);
    await expect(panel.locator('.popup-minimize')).toHaveCount(0);
    await expect(page.locator('.selection-sheet-chip')).toHaveCount(0);
    await expect(panel.locator('.sel-popup-actions button', { hasText: 'Zatvori' })).toHaveCount(0);
    // × closes it, as Esc does.
    await panel.locator('.popup-close').click();
    await expect(panel).toBeHidden();
    expect(await page.evaluate(() => selectedObject)).toBeNull();
    await clickRoute(page, 0, 0.3);
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  });

  test('a route\'s actions sit two by two with electrification below, and only "Ukloni" is red', async ({ page }) => {
    await drawRoute(page);
    await clickRoute(page, 0, 0.3);
    const order = ['sel-popup-btn-edit-track', 'sel-popup-btn-delete', 'sel-popup-btn-extend', 'sel-popup-btn-extend', 'sel-popup-btn-electrify'];
    const buttons = sheet(page).locator('.sel-popup-actions button');
    await expect(buttons).toHaveCount(5);
    const facts = await buttons.evaluateAll(list => list.map((button) => {
      const box = button.getBoundingClientRect();
      const style = getComputedStyle(button);
      return { className: button.className, x: Math.round(box.x), y: Math.round(box.y), color: style.color, background: style.backgroundColor };
    }));
    facts.forEach((fact, index) => expect(fact.className).toContain(order[index]));
    expect([facts[0].y === facts[1].y, facts[2].y === facts[3].y, facts[2].y > facts[0].y]).toEqual([true, true, true]);
    expect(facts[0].x).toBe(facts[2].x);
    const [, remove, ...rest] = facts;
    for (const other of [facts[0], ...rest]) {
      expect(other.color).toBe(facts[0].color);
      expect(other.background).toBe(facts[0].background);
      expect(other.color).not.toBe(remove.color);
    }
    expect(facts[0].background).not.toBe('rgb(220, 53, 69)');   // the old red of every button
  });

  test('"Ukloni" on a route asks first, naming its stations; Odustani and × keep it', async ({ page }) => {
    await drawRoute(page);
    await placeStation(page, 0, 0.3);
    await page.keyboard.press('Escape');
    await clickRoute(page, 0, 0.7);
    const dialog = page.locator('#confirmModal');
    await sheet(page).locator('.sel-popup-btn-delete').click();
    await expect(dialog).toBeVisible();
    await expect(page.locator('#confirmModalTitle')).toHaveText('Obrisati trasu?');
    await expect(page.locator('#confirmModalMessage')).toContainText('stanice na njoj: 1');
    await expectCloseTopRight(dialog.locator('.modal'));
    await page.locator('#confirmModalCancel').click();
    await expect(dialog).toBeHidden();
    await sheet(page).locator('.sel-popup-btn-delete').click();
    await dialog.locator('.popup-close').click();
    await expect(dialog).toBeHidden();
    expect((await plannerState(page)).tracks.length).toBe(1);
    await sheet(page).locator('.sel-popup-btn-delete').click();
    await page.locator('#confirmModalOk').click();
    await expect.poll(async () => (await plannerState(page)).tracks.length).toBe(0);
    expect((await plannerState(page)).stations.length).toBe(0);
    await expect(sheet(page)).toBeHidden();
  });

  test('the route list\'s ✕ asks first too', async ({ page }) => {
    await drawRoute(page);
    await page.locator('[data-del-track-id]').first().click();
    await expect(page.locator('#confirmModal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#confirmModal')).toBeHidden();
    expect((await plannerState(page)).tracks.length).toBe(1);
  });

  test('"Ukloni" on a station asks first, then removes only the station', async ({ page }) => {
    await drawRoute(page);
    await placeStation(page, 0, 0.5);
    await page.keyboard.press('Escape');
    const spot = await stationSpot(page, 0);
    await page.mouse.click(spot.x, spot.y);
    await sheet(page).locator('.sel-popup-btn-delete').click();
    await expect(page.locator('#confirmModalTitle')).toHaveText('Obrisati stanicu?');
    await page.locator('#confirmModalOk').click();
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(0);
    expect((await plannerState(page)).tracks.length).toBe(1);
  });

  test('each dialog and panel closes with its × at the top right, and with Esc', async ({ page }) => {
    const closers = [
      { open: () => page.locator('#openInfoModal').click(), popup: page.locator('#infoModal .modal'), esc: true },
      { open: () => page.locator('#openGameLog').click(), popup: page.locator('#gameLogModal .modal'), esc: true },
    ];
    for (const { open, popup, esc } of closers) {
      await open();
      await expect(popup).toBeVisible();
      await expectCloseTopRight(popup);
      await popup.locator('.popup-close').click();
      await expect(popup).toBeHidden();
      if (!esc) continue;
      await open();
      await expect(popup).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(popup).toBeHidden();
    }
    // The strip's ⚙ settings and 📋 list of structures, for a selected route.
    await drawRoute(page);
    await clickRoute(page, 0, 0.3);
    await page.locator('.elevation-dock-settings-btn').click();
    const settings = page.locator('.elevation-dock-settings');
    await expect(settings).toBeVisible();
    await expectCloseTopRight(settings);
    await settings.locator('.popup-close').click();
    await expect(settings).toBeHidden();
    await page.locator('.elevation-dock-objects').click();
    const objects = page.locator('#civilObjectsPanel');
    await expect(objects).toBeVisible();
    await expectCloseTopRight(objects);
    await objects.locator('.popup-close').click();
    await expect(objects).toBeHidden();
    // Leaving a drawing: the question's × closes it and drawing stays paused, as with Esc.
    await startRoute(page);
    await clickMap(page, 0.2, 0.7);
    await clickMap(page, 0.35, 0.74);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    const discard = page.locator('#discardDraftModal .modal');
    await expect(discard).toBeVisible();
    await expectCloseTopRight(discard);
    await discard.locator('.popup-close').click();
    await expect(discard).toBeHidden();
    expect(await page.evaluate(() => ({ mode: currentMode, points: currentLinePoints.length })))
      .toEqual({ mode: 'drawLine', points: 2 });
  });

  // A tram route with no electrification of its own takes the network's default, as the
  // electrification editor colours it; the panel says so instead of "Nepoznato".
  test('a route on the network default shows that value, marked as assumed; there is no "Izvor" row', async ({ page }) => {
    await drawRoute(page, undefined, { gauge: 'g1000' });
    await clickRoute(page, 0, 0.3);
    const row = sheet(page).locator('.sel-row', { hasText: 'Elektrifikacija' });
    await expect(row.locator('.sel-value')).toContainText('Kontaktni vod');
    await expect(row.locator('.sel-value-note')).toHaveCount(0);   // set when drawn: nothing assumed
    await expect(sheet(page).locator('.sel-row', { hasText: 'Izvor' })).toHaveCount(0);
    // As a saved route without a value of its own (e.g. from an older save) comes back.
    await page.evaluate(() => { project.tracks[0].electrified = null; renderSelectionSheet(); });
    await expect(row.locator('.sel-value')).toContainText('Kontaktni vod');
    await expect(row.locator('.sel-value-note')).toHaveText('pretpostavka za mrežu');
  });
});

// File exchange with Urban Game Theory.
test('Open in UGT sends the unsaved route to the new tab', async ({ page }) => {
  await drawRoute(page);
  const points = await page.evaluate(() => project.tracks[0].latlngs);
  if (await page.locator('#controls').evaluate(el => el.classList.contains('collapsed'))) {
    await page.locator('#toggleControls').click();
  }
  // Serve an empty receiver at the actual configured origin. No project leaves the browser.
  const destination = await page.evaluate(() => CITY_CONFIG.providers.ugtUrl);
  await page.context().route(new URL(destination).origin + '/**', route =>
    route.fulfill({ contentType: 'text/html', body: '<title>UGT</title>' }));
  const popup = page.waitForEvent('popup');
  await page.locator('#openUgt').press('Enter');
  const tab = await popup;
  await tab.waitForURL(new URL(destination).origin + '/**');
  const url = new URL(tab.url());
  expect(url.searchParams.get('transit')).toBe('1');
  const received = await tab.evaluate(origin => new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = async ({ data }) => resolve(JSON.parse(await data.text()));
    window.opener.postMessage({ type: 'ugt:transit-ready' }, origin, [port2]);
  }), new URL(page.url()).origin);
  await tab.close();
  expect(received.version).toBe(16);
  const nodes = received.tracks[0].osm.elements.filter(e => e.type === 'node');
  expect(nodes.map(n => [n.lat, n.lon])).toEqual(points);
  expect(await page.evaluate(() => projectDirty)).toBe(true);
});

test('UGT plan files open as rail drafts and a plan without tracks leaves edits alone', async ({ page }) => {
  const button = page.locator('#openUgt');
  await expect(button).toBeDisabled();
  await expect(page.locator('.nav-row a')).toHaveCount(1);
  const rail = { cid: 'rail', content: { roadProposal: { definition: {
    osm: { version: 0.6, elements: [
      { type: 'node', id: -1, lat: 45.805, lon: 15.977 },
      { type: 'node', id: -2, lat: 45.805, lon: 15.979 },
      { type: 'way', id: -1, nodes: [-1, -2], tags: { railway: 'rail', gauge: '1000', 'cb:segment': 'g1' } },
    ] },
    engineering: { schema: 'corridor/v1', alignments: [{ id: 'g1' }] },
  } } } };
  const park = { cid: 'park', content: { structureProposal: { kind: 'park' } } };
  async function load(designs) {
    const picker = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Učitaj iz datoteke' }).click();
    const plan = { schema: 'plan/v1', title: 'Test', designCids: designs.map(d => d.cid) };
    const json = JSON.stringify({ schema: 'ugt-plan-file/v1', plan, designs, designSources: {} });
    await (await picker).setFiles({ name: 'plan.ugt.json', mimeType: 'application/json', buffer: Buffer.from(json) });
  }
  await load([park, rail]);
  await expect(button).toBeEnabled();
  const draft = () => page.evaluate(() => ({
    gauge: project.tracks[0].gauge, points: project.tracks[0].latlngs, members: project.corridorSource.designCids,
    savedProjectId, projectDirty,
  }));
  const imported = await draft();
  expect(imported).toEqual({ gauge: 'g1000', points: [[45.805, 15.977], [45.805, 15.979]],
    members: ['park', 'rail'], savedProjectId: null, projectDirty: true });
  await load([park]);
  await expect(page.locator('.toast-error')).toContainText('nema željezničkih');
  await expect(page.locator('#discardDraftModal')).toBeHidden();
  await load([rail]);
  await page.locator('#discardDraftCancel').click();
  expect(await draft()).toEqual(imported);
});

// ─── Odbaci izmjene ─────────────────────────────────────────────────────────

test.describe('discarding changes', () => {
  // The page's own "leave this page?" question must not follow the one the user just answered.
  const countLeaveQuestions = (page) => {
    const asked = [];
    page.on('dialog', (dialog) => { asked.push(dialog.type()); void dialog.accept(); });
    return asked;
  };

  test('"Odbaci izmjene" shows with unsaved work; Odustani keeps it', async ({ page }) => {
    const button = page.locator('#discardChanges');
    await expect(button).toBeHidden();
    await drawRoute(page);
    await expect(button).toBeVisible();
    await button.click();
    await expect(page.locator('#confirmModalTitle')).toHaveText('Odbaciti izmjene?');
    await page.locator('#confirmModalCancel').click();
    expect((await plannerState(page)).tracks.length).toBe(1);
  });

  test('an unsaved project starts empty in the same place and language, asking once', async ({ page }) => {
    const asked = countLeaveQuestions(page);
    await drawRoute(page);
    await page.locator('#discardChanges').click();
    await expect(page.locator('#confirmModalMessage')).toContainText('nije spremljen');
    await Promise.all([
      page.waitForURL(url => url.searchParams.get('new') === '1' && url.searchParams.get('lang') === 'hr'),
      page.locator('#confirmModalOk').click(),
    ]);
    await waitForPlanner(page);
    expect((await plannerState(page)).tracks.length).toBe(0);
    await expect(page.locator('#discardChanges')).toBeHidden();
    expect(asked).toEqual([]);
  });

  test('a saved project goes back to its saved version, asking once', async ({ page }) => {
    const asked = countLeaveQuestions(page);
    await drawRoute(page);
    // As if this project had been saved as #77 and then changed.
    await page.evaluate(() => { savedProjectId = 77; updateShareActionAvailability(); });
    await page.locator('#discardChanges').click();
    await expect(page.locator('#confirmModalMessage')).toContainText('spremljena verzija');
    await Promise.all([
      page.waitForURL(url => url.searchParams.get('project') === '77' && url.searchParams.get('lang') === 'hr'),
      page.locator('#confirmModalOk').click(),
    ]);
    expect(asked).toEqual([]);
  });
});

async function pan(page, dx, dy) {
  await page.evaluate(([x, y]) => new Promise(resolve => {
    map.once('moveend', resolve);
    map.panBy([x, y], { animate: false });
  }), [dx, dy]);
}

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('"Dodaj točku" places points at the centre target; "Završi" finishes', async ({ page }) => {
    await startRoute(page);
    await expect(page.locator('#mapCenterTarget')).toBeVisible();
    await barButton(page, 'add-point').click();
    await pan(page, 150, 40);
    await barButton(page, 'add-point').click();
    await barButton(page, 'finish').click();
    await expect.poll(async () => (await plannerState(page)).tracks.map(track => track.nodes)).toEqual([2]);
  });

  test('a node is moved to the centre target with "Pomakni ovdje"', async ({ page }) => {
    await startRoute(page);
    await barButton(page, 'add-point').click();
    await pan(page, 100, 0);
    await barButton(page, 'add-point').click();
    await pan(page, 100, 0);
    await barButton(page, 'add-point').click();
    await barButton(page, 'finish').click();
    await expect.poll(() => page.evaluate(() => currentMode)).toBe('edit');
    const node = await nodeSpot(page, 0, 1);
    await page.touchscreen.tap(node.x, node.y);
    await expect(barButton(page, 'move-node')).toBeEnabled();
    await pan(page, 0, 80);
    await barButton(page, 'move-node').click();
    const moved = await page.evaluate(() => {
      const center = map.getCenter();
      const node = project.tracks[0].latlngs[1];
      return Math.abs(node[0] - center.lat) < 1e-6 && Math.abs(node[1] - center.lng) < 1e-6;
    });
    expect(moved).toBe(true);
  });
});

// ─── The acceptance check agreed for the edit design ────────────────────────

// At 300 px: open a route with "✎ Uredi", move a node on the map, raise its station's platform in
// the strip, undo both, redo both, and finish with the one "Gotovo", without opening another panel.
test.describe('at 300 px wide', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 300, height: 640 } });

  test('map and height edits undo, redo and finish from the one work bar', async ({ page }) => {
    // Set-up: a three-point route drawn with the centre target, a station on it, and the map
    // fitted so the route sits above the work bar and the strip.
    await startRoute(page);
    await pan(page, -100, 0);
    await barButton(page, 'add-point').click();
    await pan(page, 100, 0);
    await barButton(page, 'add-point').click();
    await pan(page, 100, 0);
    await barButton(page, 'add-point').click();
    await barButton(page, 'finish').click();
    await barButton(page, 'done').click();
    await page.evaluate(async () => {
      const track = project.tracks[0];
      const [lat, lng] = latLngAtChainage(track, trackVertexChainages(track).at(-1) * 0.3);
      await handleStationClick({ latlng: L.latLng(lat, lng) }, 'normal');
      map.fitBounds(L.latLngBounds(track.latlngs), { animate: false, paddingTopLeft: [40, 80], paddingBottomRight: [40, 400] });
    });
    await expect.poll(async () => (await plannerState(page)).stations.length).toBe(1);

    // "✎ Uredi" in the route's panel opens the map handles and the height strip together.
    await clickRoute(page, 0, 0.8);
    await page.locator('#selectionSheet .sel-popup-btn-edit-track').click();
    await expect(page.locator('#workBarActions')).toBeVisible();
    await profileHandles(page);
    const platform = () => page.evaluate(() => {
      const track = project.tracks[0];
      const station = project.stations[0];
      const dM = trackChainageAtLatLng(track, station.latlng[0], station.latlng[1]);
      return window.__verticalProfile.elevAtChainage(track.verticalProfile, dM);
    });
    const node = () => page.evaluate(() => project.tracks[0].latlngs[1].slice());
    const start = { node: await node(), platform: await platform() };

    // A node moved to the centre target.
    const nodeAt = await nodeSpot(page, 0, 1);
    await page.touchscreen.tap(nodeAt.x, nodeAt.y);
    await pan(page, 0, 30);
    await barButton(page, 'move-node').click();
    const movedNode = await node();
    expect(movedNode).not.toEqual(start.node);

    // The station's platform raised in the strip.
    // The moved route's profile is computed again before the strip takes edits.
    const { canvas } = await profileHandles(page);
    const bar = await page.evaluate(() => elevationDockStrip.getStationBars()[0]);
    await raise(page, canvas, bar, 30);
    await expect.poll(platform).toBeGreaterThan(start.platform + 0.5);
    const raisedPlatform = await platform();

    await barButton(page, 'undo').click();
    await barButton(page, 'undo').click();
    expect({ node: await node(), platform: await platform() }).toEqual(start);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    expect({ node: await node(), platform: await platform() }).toEqual({ node: movedNode, platform: raisedPlatform });

    await expect(page.locator('#mapActionPanel')).toBeVisible();
    await expect(barButton(page, 'done')).toHaveCount(1);
    await barButton(page, 'done').click();
    expect(await page.evaluate(() => currentMode)).toBe('explore');
  });
});
