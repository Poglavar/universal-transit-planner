// Headed spec for direct draw and endpoint-drag snapping to existing railways
// (replacing the old manual "Connect existing railway" mode button).
const { test, expect } = require('./fixtures.cjs');
const {
  barButton, clickMap, drag, drawRoute, mapSpot, nodeSpot,
  openPlanner, openTools, plannerState, startRoute,
} = require('./planner-ui.cjs');

// Installs a mocked 1435 mm existing railway (M202) horizontally across the
// visible viewport at fraction `railFy`, and ensures the planner's display
// layer is shown so snapping activates automatically in draw/edit modes.
async function installMockReferenceRail(page, { railFy = 0.35 } = {}) {
  const endpoints = await page.evaluate((fy) => {
    const rect = map.getContainer().getBoundingClientRect();
    const a = map.containerPointToLatLng([rect.width * 0.2, rect.height * fy]);
    const b = map.containerPointToLatLng([rect.width * 0.8, rect.height * fy]);
    const distM = map.distance(a, b);
    return {
      a: [a.lng, a.lat, 110],
      b: [b.lng, b.lat, 110],
      distM,
    };
  }, railFy);

  await page.route('**/api/transit/reference-project-geometry*', route => route.fulfill({
    json: {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: {
          projectId: 901,
          projectName: 'Main Corridor',
          lineIndex: 0,
          trackIndex: 0,
          gauge: 'g1435',
          ref: 'M202',
          name: 'South Main Line',
          chainagesM: [0, endpoints.distM],
        },
        geometry: {
          type: 'LineString',
          coordinates: [endpoints.a, endpoints.b],
        },
      }],
    },
  }));

  await page.evaluate(async () => {
    referenceRailVisible = true;
    referenceRailSnapRequest = null;
    referenceRailMapRequest = null;
    await refreshReferenceRailMapLayer();
  });

  return endpoints;
}

async function waitForSnapGeometryLoaded(page) {
  await page.waitForFunction(() => Boolean(referenceRailSnapRequest?.collection?.features?.length));
}

test.beforeEach(async ({ page }) => {
  await openPlanner(page);
});

test('removes the legacy Connect existing railway button from the tools panel', async ({ page }) => {
  await openTools(page);
  await expect(page.locator('#toggleReferenceConnection')).toHaveCount(0);
});

test('auto-snaps 1435 mm drawing to a visible existing railway with a line label, and Shift bypasses snapping', async ({ page }) => {
  const railFy = 0.35;
  await installMockReferenceRail(page, { railFy });

  // Place first point away from the reference rail via bare-map gauge choice.
  await startRoute(page, 'g1435', [0.35, 0.6]);
  await waitForSnapGeometryLoaded(page);

  // Hover near the mocked M202 line: purple marker + line label appear automatically.
  const nearRail = await mapSpot(page, 0.5, railFy + 0.01);
  await page.mouse.move(nearRail.x, nearRail.y);
  await expect(page.locator('.snap-marker-external')).toBeVisible();
  await expect(page.locator('.snap-marker-external-tooltip')).toHaveText('Spoj na M202');

  // Holding Shift hides the snap marker and lets the user place a point without connecting.
  await page.keyboard.down('Shift');
  await expect(page.locator('.snap-marker-external')).toHaveCount(0);
  await page.mouse.click(nearRail.x, nearRail.y);
  await page.keyboard.up('Shift');

  // Still drawing (did not auto-finish into a rail connection) and 2 draft points placed.
  expect(await page.evaluate(() => ({
    mode: currentMode,
    draftPoints: currentLinePoints.length,
    intents: pendingRailConnectionIntents.length,
  }))).toEqual({ mode: 'drawLine', draftPoints: 2, intents: 0 });

  // Moving to another point near M202 without Shift snaps and clicking finishes with an intent.
  const snapSpot = await mapSpot(page, 0.62, railFy + 0.008);
  await page.mouse.move(snapSpot.x, snapSpot.y);
  await expect(page.locator('.snap-marker-external')).toBeVisible();
  await expect(page.locator('.snap-marker-external-tooltip')).toHaveText('Spoj na M202');
  await page.mouse.click(snapSpot.x, snapSpot.y);

  await expect.poll(() => page.evaluate(() => ({
    tracks: project.tracks.length,
    intents: pendingRailConnectionIntents.map(intent => ({
      endpoint: intent.sourceEndpoint,
      ref: intent.target.ref,
      projectId: intent.target.projectId,
    })),
  }))).toEqual({
    tracks: 1,
    intents: [{ endpoint: 'end', ref: 'M202', projectId: 901 }],
  });
});

test('does not snap 1000 mm tracks to a 1435 mm existing railway', async ({ page }) => {
  const railFy = 0.35;
  await installMockReferenceRail(page, { railFy });

  await startRoute(page, 'g1000');
  await waitForSnapGeometryLoaded(page);

  const nearRail = await mapSpot(page, 0.5, railFy + 0.008);
  await page.mouse.move(nearRail.x, nearRail.y);
  await expect(page.locator('.snap-marker-external')).toHaveCount(0);
});

test('dragging a 1435 mm endpoint onto an existing railway connects it, and dragging away disconnects it', async ({ page }) => {
  const railFy = 0.25;
  const endpoints = await installMockReferenceRail(page, { railFy });

  // Draw a 1435 mm track above the elevation dock and stay in edit mode.
  await drawRoute(page, [[0.28, 0.45], [0.48, 0.45]], { gauge: 'g1435', leaveEdit: false });
  await waitForSnapGeometryLoaded(page);
  expect(await page.evaluate(() => isEditingUnlocked())).toBe(true);

  // Drag the end handle onto the mocked M202 line (compute screen point from rail lat/lng
  // so any auto-pan during bare-map track start does not shift the target off M202).
  const endBefore = await nodeSpot(page, 0, 1);
  const railTarget = await page.evaluate(({ a, b }) => {
    const rect = map.getContainer().getBoundingClientRect();
    const lat = (a[1] + b[1]) / 2;
    const lng = (a[0] + b[0]) / 2;
    const pt = map.latLngToContainerPoint([lat, lng]);
    return { x: rect.left + pt.x, y: rect.top + pt.y + 5 };
  }, endpoints);
  await page.mouse.move(endBefore.x, endBefore.y);
  await page.mouse.down();
  await page.mouse.move(railTarget.x, railTarget.y, { steps: 10 });
  await expect(page.locator('.snap-marker-external')).toBeVisible();
  await expect(page.locator('.snap-marker-external-tooltip')).toHaveText('Spoj na M202');
  await page.mouse.up();

  await expect.poll(() => page.evaluate(() => pendingRailConnectionIntents.map(intent => ({
    endpoint: intent.sourceEndpoint,
    ref: intent.target.ref,
  })))).toEqual([{ endpoint: 'end', ref: 'M202' }]);

  // Option A inserted the tangent landing vertex on M202 so TrackCurve renders a smooth turnout.
  const filleted = await page.evaluate(() => {
    const track = project.tracks[0];
    const plan = TrackCurve.buildCurvePlan(track.latlngs, TrackCurve.centrelineMinRadiusM(track.gauge));
    return { nodes: track.latlngs.length, violations: plan.violations.length };
  });
  expect(filleted).toEqual({ nodes: 3, violations: 0 });

  // Drag the new endpoint back away from M202: the pending connection is removed.
  const endConnected = await nodeSpot(page, 0, filleted.nodes - 1);
  const awaySpot = await mapSpot(page, 0.52, 0.45);
  await drag(page, endConnected, awaySpot, 10);

  await expect.poll(() => page.evaluate(() => pendingRailConnectionIntents.length)).toBe(0);
});

async function installMockTramTracks(page, { tramFy = 0.25, name = 'Avenija' } = {}) {
  const endpoints = await page.evaluate((fy) => {
    const rect = map.getContainer().getBoundingClientRect();
    const a = map.containerPointToLatLng([rect.width * 0.15, rect.height * fy]);
    const b = map.containerPointToLatLng([rect.width * 0.85, rect.height * fy]);
    return { a: [a.lng, a.lat], b: [b.lng, b.lat] };
  }, tramFy);

  await page.route('**/api/transit/tram-tracks*', route => route.fulfill({
    json: {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: {
          osmId: '29058347',
          gauge: 'g1000',
          referenceKind: 'tram',
          name,
          ref: null,
          oneway: 'yes',
        },
        geometry: {
          type: 'LineString',
          coordinates: [endpoints.a, endpoints.b],
        },
      }],
    },
  }));

  await page.evaluate(async () => {
    referenceTramSnapRequest = null;
    await ensureReferenceTramSnapGeometry();
  });

  return endpoints;
}

test('dragging a 1000 mm tram endpoint onto DB tram tracks snaps and applies a smooth turnout fillet', async ({ page }) => {
  const tramFy = 0.25;
  const endpoints = await installMockTramTracks(page, { tramFy, name: 'Avenija' });

  await drawRoute(page, [[0.35, 0.52], [0.48, 0.45]], { gauge: 'g1000', leaveEdit: false });
  await page.waitForFunction(() => Boolean(referenceTramSnapRequest?.collection?.features?.length));

  const endBefore = await nodeSpot(page, 0, 1);
  const tramTarget = await page.evaluate(({ a, b }) => {
    const rect = map.getContainer().getBoundingClientRect();
    const lat = (a[1] + b[1]) / 2;
    const lng = (a[0] + b[0]) / 2;
    const pt = map.latLngToContainerPoint([lat, lng]);
    return { x: rect.left + pt.x, y: rect.top + pt.y + 5 };
  }, endpoints);
  await page.mouse.move(endBefore.x, endBefore.y);
  await page.mouse.down();
  await page.mouse.move(tramTarget.x, tramTarget.y, { steps: 10 });
  await expect(page.locator('.snap-marker-external')).toBeVisible();
  await expect(page.locator('.snap-marker-external.is-invalid')).toHaveCount(0);
  await expect(page.locator('.snap-marker-external-tooltip')).toHaveText('Spoj na tramvaj (Avenija)');
  await page.mouse.up();

  const after = await page.evaluate(() => {
    const track = project.tracks[0];
    const plan = TrackCurve.buildCurvePlan(track.latlngs, TrackCurve.centrelineMinRadiusM(track.gauge));
    return {
      nodes: track.latlngs.length,
      violations: plan.violations.length,
      intents: pendingRailConnectionIntents.length,
    };
  });
  expect(after).toEqual({ nodes: 3, violations: 0, intents: 0 });
});

test('shows a red turnout warning when a 1000 mm tram approach is too tight for the minimum radius', async ({ page }) => {
  // Zoom in tightly so 12 m is clearly draggable on screen.
  await page.evaluate(() => {
    const c = map.getCenter();
    map.setView(c, 18, { animate: false });
  });
  const tramFy = 0.35;
  await installMockTramTracks(page, { tramFy, name: 'Avenija' });

  // Place a 2-node tram track starting just ~10 m south of the tram line.
  const coords = await page.evaluate((fy) => {
    const rect = map.getContainer().getBoundingClientRect();
    const onTram = map.containerPointToLatLng([rect.width * 0.5, rect.height * fy]);
    const south10m = [onTram.lat - (10 / 6371000) * 180 / Math.PI, onTram.lng];
    const south35m = [onTram.lat - (35 / 6371000) * 180 / Math.PI, onTram.lng];
    const track = createRuntimeTrack('g1000', [south10m, south35m], [0, 0]);
    project.tracks.push(track);
    enterEditMode({ focusTrack: track });
    const pt = map.latLngToContainerPoint(onTram);
    return { targetX: rect.left + pt.x, targetY: rect.top + pt.y };
  }, tramFy);

  await page.waitForFunction(() => Boolean(referenceTramSnapRequest?.collection?.features?.length));

  // Drag the south end (index 1) up onto the tram line, leaving only a 10 m vertical leg from index 0.
  const endBefore = await nodeSpot(page, 0, 1);
  await page.mouse.move(endBefore.x, endBefore.y);
  await page.mouse.down();
  await page.mouse.move(coords.targetX, coords.targetY, { steps: 10 });
  await expect(page.locator('.snap-marker-external.is-invalid')).toBeVisible();
  await expect(page.locator('.snap-marker-external-tooltip.is-invalid')).toContainText('Premalo mjesta za spojni luk');
  await page.mouse.up();

  // Invalid turnout does not insert a broken 3rd vertex.
  const nodesAfter = await page.evaluate(() => project.tracks[0].latlngs.length);
  expect(nodesAfter).toBe(2);
});
