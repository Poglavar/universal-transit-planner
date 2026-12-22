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
  await installMockReferenceRail(page, { railFy });

  // Draw a 1435 mm track above the elevation dock and stay in edit mode.
  await drawRoute(page, [[0.28, 0.45], [0.48, 0.45]], { gauge: 'g1435', leaveEdit: false });
  await waitForSnapGeometryLoaded(page);
  expect(await page.evaluate(() => isEditingUnlocked())).toBe(true);

  // Drag the end handle onto the mocked M202 line.
  const endBefore = await nodeSpot(page, 0, 1);
  const railTarget = await mapSpot(page, 0.52, railFy + 0.008);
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

  // Drag the same endpoint back away from M202: the pending connection is removed.
  const endConnected = await nodeSpot(page, 0, 1);
  const awaySpot = await mapSpot(page, 0.52, 0.45);
  await drag(page, endConnected, awaySpot, 10);

  await expect.poll(() => page.evaluate(() => pendingRailConnectionIntents.length)).toBe(0);
});
