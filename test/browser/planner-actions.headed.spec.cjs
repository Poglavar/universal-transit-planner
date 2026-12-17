// Headed suite for the planner page: each drawing and editing action done with the real mouse and
// keyboard in a visible window, asserting what changed in the project and on screen.
const { test, expect } = require('./fixtures.cjs');
const {
  clickMap, drawRoute, openPlanner, plannerState, routeSpot, startRoute,
} = require('./planner-ui.cjs');

test.beforeEach(async ({ page }) => {
  await openPlanner(page);
});

// ─── Drawing a route ────────────────────────────────────────────────────────

test.describe('drawing a route', () => {
  test('draws a route with three clicks and ✅', async ({ page }) => {
    await drawRoute(page);
    expect((await plannerState(page)).tracks).toEqual([expect.objectContaining({ gauge: 'g1435', nodes: 3 })]);
  });

  // The click that lands ON an existing route reaches that route's invisible hit strip, not the
  // map; the strip used to select the route, so a join only worked beside the line.
  test('a click on an existing route while drawing joins it instead of selecting it', async ({ page }) => {
    await drawRoute(page, [[0.2, 0.4], [0.6, 0.4]]);
    await startRoute(page);
    await clickMap(page, 0.4, 0.2);
    const onRoute = await routeSpot(page, 0, 0.5);
    await page.mouse.move(onRoute.x, onRoute.y);
    await expect.poll(() => page.evaluate(() => Boolean(snapMarker))).toBe(true);
    await page.mouse.click(onRoute.x, onRoute.y);
    // The existing route is split at the shared node; with the new route that is 3.
    const state = await plannerState(page);
    expect({ mode: state.mode, selected: state.selected, tracks: state.tracks.length })
      .toEqual({ mode: 'explore', selected: null, tracks: 3 });
  });
});
