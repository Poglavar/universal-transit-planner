'use strict';

// 2D | 3D: the planner's side of the contract planner-embed-v2 (docs/proposal-viewers.md), with a
// stand-in viewer that keeps what it is told.
const { test, expect } = require('./fixtures.cjs');
const { openPlanner, waitForPlanner } = require('./planner-ui.cjs');

const VIEWER = `<!doctype html><title>viewer</title><script>
  window.told = [];
  // Draws at once, unless a test has it hold back (window.hold).
  window.drawn = whenDrawn => parent.postMessage({ type: 'viewer:drawn', whenDrawn }, '*');
  addEventListener('message', event => {
    told.push(event.data);
    if (event.data.whenDrawn && !new URLSearchParams(location.search).has('hold')) drawn(event.data.whenDrawn);
  });
  parent.postMessage({ type: 'reljef:ready' }, '*');
</script>`;
const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

async function openSaved(page, query = '&lat=45.8&lon=15.95&zoom=15') {
  await page.route('http://localhost:8099/**', route => route.fulfill({ contentType: 'text/html', body: VIEWER }));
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
  await page.goto('/transit.html?project=88&lang=hr' + query);
  await waitForPlanner(page);
  await page.waitForFunction(() => project.tracks.length === 1);
}

const in3D = page => page.locator('[data-map-view="3d"]');
const in2D = page => page.locator('[data-map-view="2d"]');
const viewer = page => page.frames().find(frame => frame.url().startsWith('http://localhost:8099'));
async function told(page) {
  await expect.poll(async () => (await viewer(page)?.evaluate(() => told.length).catch(() => 0)) || 0).toBeGreaterThan(2);
  return viewer(page).evaluate(() => told);
}
const lastPart = (messages, part) => messages.filter(message => message[part] !== undefined).at(-1)?.[part];
const say = (page, message) => viewer(page).evaluate(data => parent.postMessage(data, '*'), message);
const address = page => Object.fromEntries(new URL(page.url()).searchParams);

test('3D is told the place, the covered edges, the clock and the vehicles before the project', async ({ page }) => {
  await openSaved(page);
  await page.evaluate(() => { setSidebarOpen(true); simClock.setSimHour(9); });
  await in3D(page).click();
  const messages = await told(page);
  expect(messages.find(message => message.view).view.metresPerPixel).toBeCloseTo(3.33, 1);
  const { right } = lastPart(messages, 'insets');
  expect(right).toBeGreaterThan(300);
  // The place in the middle of the uncovered part lies west of the map's centre.
  const { lon } = messages.find(message => message.view).view;
  expect(lon).toBeLessThan(15.95 - (right / 2 - 5) * 3.33 / 77600);
  expect(lastPart(messages, 'clock')).toEqual({ seconds: 32400, speed: 0 });
  expect(lastPart(messages, 'vehicles')).toEqual({ designs: true, existing: [] });
  expect(messages.findIndex(message => message.view)).toBeLessThan(messages.findIndex(message => message.type === 'reljef:project'));
  await expect(in3D(page)).toHaveAttribute('aria-pressed', 'true');
  expect(address(page)).toMatchObject({ view: '3d', bearing: '0', tilt: '50' });
});

test('the flat map stays in use until the viewer has drawn its view', async ({ page }) => {
  await openSaved(page);
  await page.evaluate(() => {
    for (const viewer of __TRANSIT_RUNTIME_CONFIG__.city.proposalViewers) viewer.embedQuery = 'hold=1';
  });
  await in3D(page).click();
  await told(page);
  const asks = async () => (await told(page)).filter(message => message.whenDrawn).map(message => message.whenDrawn);
  await expect.poll(asks).toEqual([1]);
  await expect(in3D(page)).toHaveAttribute('aria-busy', 'true');
  await expect(in2D(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.view-3d')).toHaveCSS('opacity', '0');
  // What is loaded is the view as it will be looked at, at its real size.
  expect(lastPart(await told(page), 'view').tilt).toBe(50);
  expect((await page.locator('.view-3d').boundingBox()).width).toBe((await page.locator('#map').boundingBox()).width);

  // The flat map can be dragged; 3D loads the new place, and an answer about the old one counts for nothing.
  const { lat } = await page.evaluate(() => map.getCenter());
  await page.mouse.move(400, 400);
  await page.mouse.down();
  await page.mouse.move(400, 550, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await asks()).length).toBeGreaterThan(1);
  expect(lastPart(await told(page), 'view').lat).toBeGreaterThan(lat);
  await viewer(page).evaluate(() => drawn(1));
  await page.waitForTimeout(300);
  await expect(in3D(page)).toHaveAttribute('aria-busy', 'true');

  // Drawn: from straight above first, like the flat map, and then it is shown and rises.
  let last = (await asks()).at(-1);
  await viewer(page).evaluate(number => drawn(number), last);
  await expect.poll(async () => (await asks()).at(-1)).toBe(last + 1);
  expect(lastPart(await told(page), 'view').tilt).toBe(0);
  await expect(page.locator('.view-3d')).toHaveCSS('opacity', '0');
  await viewer(page).evaluate(number => drawn(number), last + 1);
  await expect(page.locator('.view-3d')).toHaveCSS('opacity', '1');
  await expect(in3D(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(in3D(page)).toHaveAttribute('aria-busy', 'false');
  expect(lastPart(await told(page), 'view').tilt).toBe(50);

  // Pressed again while it loads, 3 calls it off.
  await in2D(page).click();
  await page.keyboard.press('3');
  await expect(in3D(page)).toHaveAttribute('aria-busy', 'true');
  await page.keyboard.press('3');
  await expect(in3D(page)).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.view-3d')).toBeHidden();
  expect(address(page).view).toBeUndefined();
});

test('a viewer whose data does not arrive is not waited for, and can be tried again', async ({ page }) => {
  await openSaved(page);
  const hold = query => page.evaluate((embedQuery) => {
    for (const viewer of __TRANSIT_RUNTIME_CONFIG__.city.proposalViewers) viewer.embedQuery = embedQuery;
  }, query);
  await hold('hold=1');
  await in3D(page).click();
  await told(page);
  await expect.poll(async () => lastPart(await told(page), 'whenDrawn')).toBe(1);
  // Word of an earlier view counts for nothing.
  await say(page, { type: 'viewer:stuck', whenDrawn: 0 });
  await page.waitForTimeout(300);
  await expect(in3D(page)).toHaveAttribute('aria-busy', 'true');

  await say(page, { type: 'viewer:stuck', whenDrawn: 1 });
  await expect(in3D(page)).toHaveAttribute('aria-busy', 'false');
  await expect(in2D(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('podaci za kartu ne stižu')).toBeVisible();
  await expect(page.locator('.view-3d')).toHaveCount(0);
  expect(address(page).view).toBeUndefined();

  await hold('');
  await in3D(page).click();
  await expect(in3D(page)).toHaveAttribute('aria-pressed', 'true');
});

test('looked at and not moved, the flat map comes back as it was; moved, it follows', async ({ page }) => {
  await openSaved(page);
  await page.keyboard.press('3');
  await told(page);
  await in2D(page).click();
  expect(address(page)).toMatchObject({ lat: '45.800000', lon: '15.950000', zoom: '15' });
  expect(address(page).view).toBeUndefined();

  await in3D(page).click();
  await say(page, { type: 'viewer:view', view: { lat: 45.81, lon: 15.98, metresPerPixel: 1.665, bearing: 30, tilt: 40 } });
  await expect.poll(() => address(page).bearing).toBe('30');
  await say(page, { type: 'viewer:leave' });
  await expect(page.locator('.view-3d')).toBeHidden();
  const { lat, lon, zoom } = await page.evaluate(() => ({ lat: map.getCenter().lat, lon: map.getCenter().lng, zoom: map.getZoom() }));
  expect(zoom).toBeCloseTo(16, 1);
  expect(Math.abs(lat - 45.81)).toBeLessThan(0.002);
  expect(Math.abs(lon - 15.98)).toBeLessThan(0.006);
});

test('3D follows the clock and the planner\'s own moves', async ({ page }) => {
  await openSaved(page, '&lat=45.8&lon=15.95&zoom=15&view=3d&bearing=90&tilt=30');
  await expect(in3D(page)).toHaveAttribute('aria-pressed', 'true');
  expect(lastPart(await told(page), 'view')).toMatchObject({ bearing: 90, tilt: 30 });
  await page.evaluate(() => { simClock.setSpeed(3); simClock.setPaused(false); });
  await expect.poll(async () => lastPart(await told(page), 'clock').speed).toBe(64);
  await page.evaluate(() => map.setView([45.82, 15.9], 16, { animate: false }));
  await expect.poll(async () => lastPart(await told(page), 'view').lat.toFixed(2)).toBe('45.82');
});

test('drawing goes back to the flat map; editing heights stays beside 3D', async ({ page }) => {
  await openSaved(page);
  await in3D(page).click();
  await told(page);
  await page.evaluate(() => startHeightEditing(project.tracks[0]));
  await expect(page.locator('.view-3d')).toHaveAttribute('data-size', 'full');
  await expect(page.locator('.view-3d')).toBeVisible();
  await page.evaluate(() => { setMode('explore'); setMode('drawLine'); });
  await expect(page.locator('.view-3d')).toBeHidden();
  await expect(in2D(page)).toHaveAttribute('aria-pressed', 'true');
});

test('the small window follows the spot being worked on, and enlarged stays there', async ({ page }) => {
  await openSaved(page);
  await page.evaluate(() => startHeightEditing(project.tracks[0]));
  await expect(page.locator('#openReliefPreview')).toBeEnabled();
  await page.locator('#openReliefPreview').click();
  // Nothing is pointed at yet: the far end of the line.
  expect(lastPart(await told(page), 'view')).toMatchObject({ lat: 45.8, lon: 15.96 });
  await expect(page.locator('.view-3d')).toHaveAttribute('data-size', 'window');
  expect(address(page).view).toBeUndefined();
  await page.locator('.view-3d-enlarge').click();
  await expect.poll(() => address(page).view).toBe('3d');
  await in2D(page).click();
  // The end of the line stands in the middle of the part no panel covers.
  const at = await page.evaluate(() => { const { x, y } = map.latLngToContainerPoint([45.8, 15.96]); return { x, y, dock: document.getElementById('elevationDock').getBoundingClientRect().top }; });
  expect(at.y).toBeLessThan(at.dock);
  expect(await page.evaluate(() => map.getZoom())).toBeGreaterThan(16.5);
});

for (const width of [320, 390]) {
  test(`at ${width} px the switch, undo, the clock and the menu button do not cover each other`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openSaved(page);
    await page.evaluate(() => { setSidebarOpen(false); document.getElementById('undoMapAction').classList.remove('hidden'); });
    await in3D(page).click();
    await told(page);
    const boxes = [];
    for (const id of ['#simPanel', '#mapViewSwitch', '#undoMapAction', '#toggleControls']) boxes.push({ id, ...await page.locator(id).boundingBox() });
    for (const box of boxes) {
      expect(box.x, box.id).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, box.id).toBeLessThanOrEqual(width);
      for (const other of boxes.slice(boxes.indexOf(box) + 1)) {
        const apart = box.x + box.width <= other.x || other.x + other.width <= box.x || box.y + box.height <= other.y || other.y + other.height <= box.y;
        expect(apart, `${box.id} and ${other.id}`).toBe(true);
      }
    }
  });
}
