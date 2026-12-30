'use strict';

// 2D | 3D: the planner's side of the contract planner-embed-v2 (docs/proposal-viewers.md), with a
// stand-in viewer that keeps what it is told.
const { test, expect } = require('./fixtures.cjs');
const { openPlanner, waitForPlanner } = require('./planner-ui.cjs');

const VIEWER = `<!doctype html><title>viewer</title><script>
  window.told = [];
  // Draws at once, unless a test has it hold back (window.hold).
  window.drawn = whenDrawn => parent.postMessage({ type: 'viewer:drawn', whenDrawn }, '*');
  // Its camera is there at once, unless a test keeps it on its way (window.flying).
  window.there = whenThere => parent.postMessage({ type: 'viewer:there', whenThere }, '*');
  addEventListener('message', event => {
    told.push(event.data);
    if (event.data.whenDrawn && !new URLSearchParams(location.search).has('hold')) drawn(event.data.whenDrawn);
    if (event.data.whenThere && !window.flying) there(event.data.whenThere);
  });
  parent.postMessage({ type: 'reljef:ready' }, '*');
</script>`;
const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

async function openSaved(page, query = '&lat=45.8&lon=15.95&zoom=15', more = {}) {
  await page.route('http://localhost:8099/**', route => route.fulfill({ contentType: 'text/html', body: VIEWER }));
  await openPlanner(page);
  await page.route('**/api/transit/projects/88', route => route.fulfill({ json: {
    id: 88, author_name: 'Fixture', metrics_status: 'ready',
    project_data: {
      version: 15, walkMinutes: 10, lines: [], transferLinks: [], stations: [],
      tracks: [{ gauge: 'g1000', latlngs: [[45.8, 15.94], [45.8, 15.96]], levels: [0, 0] }],
      ...more,
    },
    computed_data: { stations: [] },
  } }));
  await page.route('**/tile.openstreetmap.org/**', route => route.fulfill({ contentType: 'image/png', body: TILE }));
  await page.goto('/transit.html?project=88&lang=hr' + query);
  await waitForPlanner(page);
  await page.waitForFunction(count => project.tracks.length === count, more.tracks?.length ?? 1);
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
  expect(lastPart(messages, 'clock')).toEqual({ seconds: expect.closeTo(32400, -2), speed: 4 });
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
  await expect(page.locator('.view-3d')).toBeHidden();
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

test('a slow viewer is waited for as long as pieces of its view keep coming, and says how much is there', async ({ page }) => {
  await page.clock.install();
  await openSaved(page);
  await page.evaluate(() => {
    for (const viewer of __TRANSIT_RUNTIME_CONFIG__.city.proposalViewers) viewer.embedQuery = 'hold=1';
  });
  await in3D(page).click();
  await told(page);
  await expect.poll(async () => lastPart(await told(page), 'whenDrawn')).toBe(1);
  await expect(in3D(page)).not.toHaveAttribute('data-loaded');
  for (const [share, shown] of [[0.12, '12'], [0.45, '45'], [0.4, '45'], [1, '99']]) {
    await page.clock.fastForward(70000);
    await say(page, { type: 'viewer:coming', whenDrawn: 1, share });
    await expect(in3D(page)).toHaveAttribute('data-loaded', shown);
    await expect(in3D(page)).toHaveAttribute('aria-busy', 'true');
  }
  await expect(in3D(page)).toHaveAttribute('title', /99 %/);
  // Not a word for a minute and a half.
  await page.clock.fastForward(91000);
  await expect(in3D(page)).toHaveAttribute('aria-busy', 'false');
  await expect(in3D(page)).not.toHaveAttribute('data-loaded');
  await expect(page.getByText('3D prikaz nije se uspio učitati')).toBeVisible();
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

test('left, 3D comes down to the flat map under it and then gives way to it', async ({ page }) => {
  await openSaved(page);
  await in3D(page).click();
  await told(page);
  const panel = page.locator('.view-3d');
  await expect(in3D(page)).toHaveAttribute('aria-pressed', 'true');
  await viewer(page).evaluate(() => { window.flying = true; });
  await say(page, { type: 'viewer:view', view: { lat: 45.81, lon: 15.98, metresPerPixel: 1.665, bearing: 30, tilt: 40 } });
  await expect.poll(() => address(page).bearing).toBe('30');

  // The page is the flat map's at once, and that lies where 3D comes down.
  await in2D(page).click();
  await expect(in2D(page)).toHaveAttribute('aria-pressed', 'true');
  expect(address(page).view).toBeUndefined();
  expect(await page.evaluate(() => map.getZoom())).toBeCloseTo(16, 1);
  await expect.poll(async () => lastPart(await told(page), 'view').tilt).toBe(0);
  const down = lastPart(await told(page), 'view');
  expect(down.bearing).toBe(0);
  expect(down.lat).toBeCloseTo(45.81, 5);
  expect(down.lon).toBeCloseTo(15.98, 5);
  expect(down.metresPerPixel).toBeCloseTo(1.665, 3);
  await expect(panel).toHaveCSS('opacity', '1');

  // Pressed again on the way, 3D rises to where it was looked at from.
  await in3D(page).click();
  await expect(in3D(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(in3D(page)).toHaveAttribute('aria-busy', 'false');
  await expect.poll(async () => lastPart(await told(page), 'view')).toEqual({ bearing: 30, tilt: 40 });
  await expect(panel).toHaveCSS('opacity', '1');

  // Word of the flight that was called off counts for nothing; of the last one, it ends it.
  const called = lastPart(await told(page), 'whenThere');
  await in2D(page).click();
  await expect.poll(async () => lastPart(await told(page), 'whenThere')).toBe(called + 1);
  await viewer(page).evaluate(number => there(number), called);
  await page.waitForTimeout(400);
  await expect(panel).toHaveCSS('opacity', '1');
  await viewer(page).evaluate(number => there(number), called + 1);
  await expect(panel).toBeHidden();

  // A click on the map does not wait for it, and is not a click on the flat map.
  await in3D(page).click();
  await expect(in3D(page)).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => { window.clicks = 0; map.on('click', () => { window.clicks += 1; }); });
  await in2D(page).click();
  await expect(panel).toBeVisible();
  await page.mouse.click(300, 400);
  await expect(panel).toBeHidden({ timeout: 1000 });
  expect(await page.evaluate(() => window.clicks)).toBe(0);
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

for (const width of [320, 360, 375, 390]) {
  test(`at ${width} px the switch, undo, the clock and the menu button do not cover each other`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openSaved(page);
    await page.evaluate(() => { setSidebarOpen(false); document.getElementById('undoMapAction').classList.remove('hidden'); });
    await in3D(page).click();
    await told(page);
    for (const clock of ['open', 'put away']) {
      const boxes = [];
      for (const id of ['#simPanel', '#mapViewSwitch', '#undoMapAction', '#toggleControls']) boxes.push({ id, ...await page.locator(id).boundingBox() });
      for (const box of boxes) {
        expect(box.x, box.id).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, box.id).toBeLessThanOrEqual(width);
        for (const other of boxes.slice(boxes.indexOf(box) + 1)) {
          const apart = box.x + box.width <= other.x || other.x + other.width <= box.x || box.y + box.height <= other.y || other.y + other.height <= box.y;
          expect(apart, `${box.id} and ${other.id}, clock ${clock}`).toBe(true);
        }
      }
      // The switch stands beside the menu button, or under it where the open clock leaves no room.
      const [, choice, , menu] = boxes;
      if (clock === 'open' && width < 370) {
        expect(choice.y).toBeGreaterThanOrEqual(menu.y + menu.height);
        expect(choice.x + choice.width).toBeCloseTo(menu.x + menu.width, 0);
      } else expect(choice.y).toBeCloseTo(menu.y, 0);
      if (clock === 'open') await page.locator('#simPanelToggle').click();
    }
  });
}

// Two lines share the first track; only the second runs on the other one.
const SHARED = {
  tracks: [
    { gauge: 'g1000', latlngs: [[45.8, 15.94], [45.8, 15.96]], levels: [0, 0] },
    { gauge: 'g1000', latlngs: [[45.81, 15.94], [45.81, 15.96]], levels: [0, 0] },
  ],
  stations: [[0, 45.8, 15.942], [0, 45.8, 15.958], [1, 45.81, 15.942], [1, 45.81, 15.958]]
    .map(([trackIndex, lat, lon], index) => ({ trackIndex, lineIndex: trackIndex, latlng: [lat, lon], name: `Postaja ${index + 1}`, autoNamed: false, stationType: 'normal' })),
  lines: [
    { stationIndices: [0, 1], depotStationIndex: 0, trainCount: 2, color: '#2563eb' },
    { stationIndices: [2, 3], depotStationIndex: 2, trainCount: 1, color: '#dc2626' },
  ],
};

test('a click in 3D opens what it met in the panel, and what is selected there is marked in 3D', async ({ page }) => {
  await openSaved(page, undefined, SHARED);
  await page.evaluate(() => setSidebarOpen(true));
  await in3D(page).click();
  await told(page);
  await expect(in3D(page)).toHaveAttribute('aria-pressed', 'true');
  const marked = async () => lastPart(await told(page), 'selected');
  const selected = () => page.evaluate(() => (selectedObject ? [selectedObject.type, selectedObject.id] : null));
  const pick = picked => say(page, { type: 'viewer:pick', picked: picked && { x: 700, y: 300, ...picked } });
  const sheet = page.locator('#selectionSheet');
  const views = async () => (await told(page)).filter(message => message.view).length;
  await expect.poll(marked).toBe(null);
  const before = await views();

  await pick({ kind: 'station', index: 3, lat: 45.81, lon: 15.958 });
  await expect(sheet).toContainText('Postaja 4');
  await expect.poll(marked).toEqual({ kind: 'station', index: 3 });

  // A track where one line runs opens that line; past its last stop, the track.
  await pick({ kind: 'track', index: 1, lat: 45.81, lon: 15.95 });
  await expect(sheet).toContainText('Linija 2');
  await expect.poll(marked).toEqual({ kind: 'line', index: 1 });
  await pick({ kind: 'track', index: 1, lat: 45.81, lon: 15.9405 });
  await expect(sheet).toContainText('Trasa');
  await expect.poll(marked).toEqual({ kind: 'track', index: 1 });

  await pick({ kind: 'train', index: 0, train: 1, lat: 45.8, lon: 15.95 });
  await expect(sheet).toContainText('Vlak');
  await expect.poll(marked).toEqual({ kind: 'train', index: 0, train: 1 });
  await page.waitForTimeout(500);
  expect(await views()).toBe(before);   // 3D stays where it is
  await expect(in3D(page)).toHaveAttribute('aria-pressed', 'true');

  // Clicked where the panel opens, it is brought out from under it.
  await pick({ kind: 'station', index: 0, lat: 45.8, lon: 15.942, x: 120, y: 200 });
  await expect(sheet).toContainText('Postaja 1');
  await expect.poll(views).toBe(before + 1);
  expect(lastPart(await told(page), 'view')).toMatchObject({ lat: 45.8, lon: 15.942 });

  await pick(null);
  await expect.poll(selected).toBe(null);
  await expect.poll(marked).toBe(null);

  // The other way: chosen in the panel's list, marked in 3D.
  await page.evaluate(() => selectObject('track', project.tracks[0].id, project.tracks[0]));
  await expect.poll(marked).toEqual({ kind: 'track', index: 0 });
});

test('station names and coloured lines are switched in 3D, and the flat map keeps its own switches', async ({ page }) => {
  await openSaved(page);
  const row = id => page.locator(`#group-symbols label[for="${id}"]`);
  await page.evaluate(() => setSidebarOpen(true));
  await page.locator('#group-symbols summary').click();
  await expect(row('toggleTrackLines')).toBeVisible();
  await expect(row('toggle3dLines')).toBeHidden();

  await in3D(page).click();
  const marks = async () => lastPart(await told(page), 'marks');
  await expect.poll(marks).toEqual({ stationNames: true, lines: true });
  await expect(row('toggleTrackLines')).toBeHidden();
  await expect(row('toggleDemandLabels')).toBeHidden();
  await row('toggle3dStationNames').click();
  await expect.poll(marks).toEqual({ stationNames: false, lines: true });
  await row('toggle3dLines').click();
  await expect.poll(marks).toEqual({ stationNames: false, lines: false });

  await in2D(page).click();
  await expect(row('toggle3dLines')).toBeHidden();
  await expect(page.locator('#toggleTrackLines')).toBeChecked();
  await page.reload();
  await waitForPlanner(page);
  await expect(page.locator('#toggle3dLines')).not.toBeChecked();
});

test('the clock and its sky are written only when they change, so that 3D beside them can rest', async ({ page }) => {
  await openSaved(page);
  const writes = act => page.evaluate(async run => {
    let count = 0;
    const seen = new MutationObserver(records => { count += records.length; });
    for (const id of ['timeClockDisplay', 'skyStrip']) seen.observe(document.getElementById(id), { attributes: true, childList: true, subtree: true });
    if (run) simClock.setSimHour(simClock.getSimHour() + 3);
    await new Promise(resolve => setTimeout(resolve, 500));
    seen.disconnect();
    return count;
  }, act);
  await page.evaluate(() => { simClock.setPaused(true); simClock.setSimHour(9); });
  await page.waitForTimeout(200);
  expect(await writes(false)).toBe(0);
  expect(await writes(true)).toBeGreaterThan(0);
  await expect(page.locator('#timeClockDisplay')).toHaveText('12:00');
});
