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
