'use strict';

const { test, expect } = require('./fixtures.cjs');
const { openPlanner, waitForPlanner } = require('./planner-ui.cjs');

const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

async function openSaved(page, query = '') {
  await openPlanner(page);
  await page.route('**/api/transit/projects/88', route => route.fulfill({ json: {
    id: 88, author_name: 'Fixture', metrics_status: 'ready',
    project_data: {
      version: 15, walkMinutes: 10, lines: [], transferLinks: [], stations: [],
      tracks: [{ gauge: 'g1000', latlngs: [[45.8, 15.94], [45.8, 15.96]], levels: [0, 0] }],
    },
    computed_data: { stations: [] },
  } }));
  await page.route('**/tile.openstreetmap.org/**', route => route.fulfill({ contentType: 'image/png', body: TILE }));
  await page.route('**/api/parcels/**', route => route.fulfill({ contentType: 'image/png', body: TILE }));
  await page.goto('/transit.html?project=88&lang=hr' + query);
  await waitForPlanner(page);
  await page.waitForFunction(() => project.tracks.length === 1);
}

const shownView = page => page.evaluate(() => {
  const { lat, lng } = map.getCenter();
  return [lat.toFixed(4), lng.toFixed(4), map.getZoom().toFixed(1)];
});
const addressView = page => {
  const params = new URL(page.url()).searchParams;
  return [Number(params.get('lat')).toFixed(4), Number(params.get('lon')).toFixed(4), Number(params.get('zoom')).toFixed(1)];
};

test('moving the map writes the view to the address, and that address opens the same view', async ({ page }) => {
  await openSaved(page);
  await expect.poll(async () => addressView(page).join() === (await shownView(page)).join()).toBe(true);
  const whole = await shownView(page);

  await page.mouse.move(400, 300);
  await page.mouse.wheel(0, -900);
  await page.mouse.down();
  await page.mouse.move(520, 380, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await shownView(page)).join() !== whole.join()
    && addressView(page).join() === (await shownView(page)).join()).toBe(true);
  const chosen = await shownView(page);

  await page.reload();
  await waitForPlanner(page);
  await page.waitForFunction(() => project.tracks.length === 1);
  await page.waitForTimeout(600); // a fit would still be moving
  expect(await shownView(page)).toEqual(chosen);

  // Another project opened from here is shown whole, not at the old view.
  await page.evaluate(() => loadSavedProject('88'));
  await expect.poll(() => shownView(page)).toEqual(whole);
});

test('streets stay on the map at the closest zoom under an overlay', async ({ page }) => {
  await openSaved(page, '&layers=public&lat=45.8&lon=15.95&zoom=19');
  expect(await page.evaluate(() => [map.getZoom(), map.getMaxZoom()])).toEqual([19, 19]);
  await expect(page.locator('.leaflet-tile-pane img[src*="openstreetmap.org/19/"]').first()).toBeVisible();
});

for (const width of [1280, 320]) {
  test(`the link button copies the view and refuses unsaved changes, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async url => { window.copiedUrl = url; } },
    }));
    await openSaved(page, '&lat=45.81&lon=15.97&zoom=16.25');
    await page.evaluate(() => setSidebarOpen(true));
    await page.locator('#controls').evaluate(menu => Promise.all(menu.getAnimations().map(slide => slide.finished)));
    const boxes = [];
    for (const id of ['#copyViewLink', '#togglePlannerSound', '#toggleControls']) boxes.push(await page.locator(id).boundingBox());
    expect(new Set(boxes.map(box => `${box.y} ${box.width} ${box.height}`)).size).toBe(1);
    expect(boxes[0].x).toBeLessThan(boxes[1].x);
    expect(boxes[2].x + boxes[2].width).toBeLessThanOrEqual(width);
    await page.locator('#copyViewLink').click();
    expect(Object.fromEntries(new URL(await page.evaluate(() => window.copiedUrl)).searchParams))
      .toEqual({ project: '88', lang: 'hr', lat: '45.810000', lon: '15.970000', zoom: '16.25' });

    await page.evaluate(() => { window.copiedUrl = null; markProjectDirty(); });
    await page.locator('#copyViewLink').click();
    expect(await page.evaluate(() => window.copiedUrl)).toBe(null);
  });
}
