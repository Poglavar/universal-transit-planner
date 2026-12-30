// Drives the planner page (transit.html) the way a person does, for the headed suite: real clicks,
// drags and keys on what is on screen. The page is read only to assert and to find where to point
// (a route, a node), never to act. Every API host is mocked, so no backend is needed.
const { expect } = require('./fixtures.cjs');

// Metres between two [lon, lat] points (haversine).
function distanceM([lon1, lat1], [lon2, lat2]) {
  const rad = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * rad / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(a));
}

// Flat terrain at a fixed height, in the shape POST /api/terrain/profile answers: a sample every
// stepM metres along the route, as distance along it and height above sea level.
function flatProfile({ coordinates = [], stepM = 20, source = 'dgu-dtm-20m' } = {}, elevAslM = 100) {
  let lengthM = 0;
  for (let i = 1; i < coordinates.length; i++) lengthM += distanceM(coordinates[i - 1], coordinates[i]);
  const points = [];
  for (let dM = 0; dM < lengthM; dM += stepM) points.push({ dM, elevAslM });
  points.push({ dM: lengthM, elevAslM });
  return { source, stepM, points };
}

// The answers drawing, placing stations and saving need; every other API request fails, as it
// does when a provider is down.
async function mockPlannerApi(page) {
  await page.addInitScript(() => {
    try { localStorage.setItem('utp-language', 'hr'); } catch (_) { /* storage not ready */ }
  });
  await page.route('http://mocked.planner.test/**', route => route.abort());
  await page.route('**/api/terrain/profile', route => {
    const body = route.request().postDataJSON?.() || {};
    return route.fulfill({ json: flatProfile(body) });
  });
  await page.route('**/api/transit/projects/rail-geometry*', route => route.fulfill({
    json: { type: 'FeatureCollection', features: [] },
  }));
  await page.route('**/api/transit/tram-tracks*', route => route.fulfill({
    json: { type: 'FeatureCollection', features: [] },
  }));
  await page.route('**/api/transit/rail-tracks*', route => route.fulfill({
    json: { type: 'FeatureCollection', features: [] },
  }));
  for (const [name, json] of [['tram-stops', []], ['tram-paths', {}], ['tram-switch-rules', { version: 1, switches: {} }], ['rail-trips', []]]) {
    await page.route(`**/api/transit/${name}`, route => route.fulfill({ json }));
  }
  await page.route('**/api/transit/station-catchment', route => route.fulfill({
    json: { catchmentPolygon: null, catchmentPopulation: 1200, catchmentJobs: 600 },
  }));
  // No named road nearby: stations get their generic serial name.
  await page.route('**/api/roads?*', route => route.fulfill({ json: { type: 'FeatureCollection', features: [] } }));
  // An even town of 144 squares around the middle of the map.
  await page.route('**/api/buildings/estimate-cells', route => route.fulfill({
    json: { cell_m: 500, least: 100, cells: Array.from({ length: 144 }, (_, at) => [45.785 + Math.floor(at / 12) * 0.0045, 15.93 + (at % 12) * 0.0065, 5500, 4500]) },
  }));
  await page.route('**/api/water?*', route => route.fulfill({ json: { type: 'FeatureCollection', features: [] } }));
}

async function openPlanner(page) {
  await mockPlannerApi(page);
  await page.goto('/transit.html?new=1&lang=hr', { waitUntil: 'load' });
  await waitForPlanner(page);
}

// The planner is up: also after the page reloads itself.
async function waitForPlanner(page) {
  // The planner's globals are `let`s: reading one before transit.js has run throws, so the check
  // catches until they exist.
  await page.waitForFunction(() => {
    try {
      return map._loaded && Array.isArray(project.tracks) && typeof syncMapActionButtons === 'function';
    } catch (_) {
      return false;
    }
  });
}

// What a person could see changed, in one object so a failure shows it all.
function plannerState(page) {
  return page.evaluate(() => ({
    mode: currentMode,
    draftPoints: currentLinePoints.length,
    selected: selectedObject ? selectedObject.type : null,
    tracks: project.tracks.map(track => ({ id: track.id, gauge: track.gauge, nodes: track.latlngs.length })),
    stations: project.stations.map(station => ({ id: station.id, trackId: station.trackId, type: station.stationType, name: station.name })),
    lines: project.lines.map(line => ({ id: line.id, stations: (line.stationIds || []).length, trains: (line.trains || []).length })),
  }));
}

// The spot, once the map under it has come to rest and no message stands over it: outside drawing a
// click on a message copies it, so a person waits those few seconds too.
async function clearSpot(page, find) {
  let spot;
  await expect.poll(async () => {
    const before = spot;
    spot = await find();
    if (!spot) return 'clear';
    if (!before || Math.hypot(spot.x - before.x, spot.y - before.y) > 0.5) return 'moving';
    return page.evaluate(({ x, y }) => (document.elementFromPoint(x, y)?.closest('.toast') ? 'under a message' : 'clear'), spot);
  }, { message: 'the spot to click', timeout: 12000, intervals: [50, 100, 250] }).toBe('clear');
  return spot;
}

// Page coordinates of a spot given as fractions of the map, checked to be bare map: a spot under
// a panel would test the panel, not the map. A route's own hit strip counts as map.
async function mapSpot(page, fx, fy) {
  const spot = await clearSpot(page, () => page.evaluate(([x, y]) => {
    const rect = map.getContainer().getBoundingClientRect();
    const point = { x: rect.left + rect.width * x, y: rect.top + rect.height * y };
    const element = document.elementFromPoint(point.x, point.y);
    const blockedBy = element?.closest('#mapActionToolbar, #elevationDock, #selectionSheet, .leaflet-control, .toast, .drawing-toolbar')
      || (element?.closest('#map') ? null : element);
    return { ...point, blockedBy: blockedBy ? (blockedBy.id || String(blockedBy.className) || blockedBy.tagName) : null };
  }, [fx, fy]));
  expect(spot.blockedBy, `map spot ${fx},${fy} is covered`).toBeNull();
  return { x: spot.x, y: spot.y };
}

async function clickMap(page, fx, fy) {
  const spot = await mapSpot(page, fx, fy);
  await page.mouse.click(spot.x, spot.y);
  return spot;
}

// The screen point at fraction t of a route's length, measured on screen.
function routeSpot(page, trackIndex, t) {
  return clearSpot(page, () => page.evaluate(([index, fraction]) => {
    const track = project.tracks[index];
    const rect = map.getContainer().getBoundingClientRect();
    const points = track.latlngs.map(latlng => map.latLngToContainerPoint(latlng));
    const lengths = points.slice(1).map((point, i) => point.distanceTo(points[i]));
    let remaining = fraction * lengths.reduce((sum, length) => sum + length, 0);
    for (let i = 0; i < lengths.length; i++) {
      if (remaining <= lengths[i] || i === lengths.length - 1) {
        const share = lengths[i] > 0 ? Math.min(1, remaining / lengths[i]) : 0;
        return {
          x: rect.left + points[i].x + (points[i + 1].x - points[i].x) * share,
          y: rect.top + points[i].y + (points[i + 1].y - points[i].y) * share,
        };
      }
      remaining -= lengths[i];
    }
    return null;
  }, [trackIndex, t]));
}

// The screen point of a route's node.
function nodeSpot(page, trackIndex, vertexIndex) {
  return clearSpot(page, () => page.evaluate(([index, vertex]) => {
    const rect = map.getContainer().getBoundingClientRect();
    const point = map.latLngToContainerPoint(project.tracks[index].latlngs[vertex]);
    return { x: rect.left + point.x, y: rect.top + point.y };
  }, [trackIndex, vertexIndex]));
}

function stationSpot(page, stationIndex) {
  return clearSpot(page, () => page.evaluate(index => {
    const rect = map.getContainer().getBoundingClientRect();
    const point = map.latLngToContainerPoint(project.stations[index].latlng);
    return { x: rect.left + point.x, y: rect.top + point.y };
  }, stationIndex));
}

async function drag(page, from, to, steps = 8) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps });
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

async function openTools(page) {
  if (!(await page.evaluate(() => isEditingUnlocked()))) {
    await page.evaluate(() => setEditUnlocked(true));
  }
  await expect.poll(() => page.evaluate(() => isEditingUnlocked())).toBe(true);
}

async function closeTools(page) {
  if (await page.evaluate(() => isEditingUnlocked())) {
    await page.evaluate(() => setEditUnlocked(false));
  }
  await expect.poll(() => page.evaluate(() => isEditingUnlocked())).toBe(false);
}

const barButton = (page, id) => (
  id === 'undo'
    ? page.locator('#undoMapAction')
    : page.locator(`[data-work-action="${id}"]`)
);

// Clicks the "+" a bare-map click offers and returns the button of the given gauge it opens.
async function openGaugeChoice(page, gauge = 'g1435') {
  await page.locator('.map-ctx-btn[data-ctx-action="new-track"]').click();
  const gaugeBtn = page.locator(`.map-ctx-btn[data-ctx-action="start-track-${gauge}"]`);
  await expect(gaugeBtn).toBeVisible();
  return gaugeBtn;
}

// Starts a route on the map by clicking a spot, its "+" and a gauge.
async function startRoute(page, gauge = 'g1435', spot = [0.2, 0.5]) {
  await openTools(page);
  await clickMap(page, spot[0], spot[1]);
  await (await openGaugeChoice(page, gauge)).click();
}

// The default route: three points across the middle of the map.
const ROUTE = [[0.2, 0.5], [0.38, 0.54], [0.56, 0.5]];

// Draws a route via bare-map click, "+" and gauge choice and finishes it with the floating ✓ button.
async function drawRoute(page, spots = ROUTE, { gauge = 'g1435', leaveEdit = false } = {}) {
  const before = (await plannerState(page)).tracks.length;
  const [first, ...rest] = spots;
  await startRoute(page, gauge, first);
  for (const [fx, fy] of rest) await clickMap(page, fx, fy);
  await expect(page.locator('.draft-finish-btn')).toBeVisible();
  await page.locator('.draft-finish-btn').click();
  await expect.poll(() => page.evaluate(() => currentMode)).toBe('explore');
  if (leaveEdit) {
    await closeTools(page);
  }
  await expect.poll(async () => (await plannerState(page)).tracks.length).toBe(before + 1);
  return before;
}

// Places a normal station via track click -> Station icon (or a depot at a track end node).
async function placeStation(page, trackIndex, t, type = 'normal') {
  const before = (await plannerState(page)).stations.length;
  await openTools(page);
  if (await page.evaluate(() => currentMode) !== 'explore') {
    await page.keyboard.press('Escape');
  }
  if (type === 'depot') {
    const trackLen = await page.evaluate(idx => project.tracks[idx]?.latlngs?.length || 0, trackIndex);
    const vertexIndex = t >= 0.5 ? Math.max(0, trackLen - 1) : 0;
    const spot = await nodeSpot(page, trackIndex, vertexIndex);
    await page.mouse.click(spot.x, spot.y);
    await page.locator('.map-ctx-btn[data-ctx-action="add-depot"]').click();
  } else {
    const spot = await routeSpot(page, trackIndex, t);
    await page.mouse.click(spot.x, spot.y);
    await page.locator('.map-ctx-btn[data-ctx-action="add-station"]').click();
  }
  await expect.poll(async () => (await plannerState(page)).stations.length).toBe(before + 1);
  return before;
}

// Selects a route by clicking it on the map (outside any editing mode).
async function clickRoute(page, trackIndex, t = 0.5) {
  const spot = await routeSpot(page, trackIndex, t);
  await page.mouse.click(spot.x, spot.y);
  return spot;
}

const sheet = page => page.locator('#selectionSheet');
const sheetButton = (page, cls) => page.locator(`#selectionSheet .${cls}`);

module.exports = {
  ROUTE,
  barButton,
  clickMap,
  clickRoute,
  closeTools,
  drag,
  drawRoute,
  mapSpot,
  mockPlannerApi,
  nodeSpot,
  openGaugeChoice,
  openPlanner,
  openTools,
  placeStation,
  plannerState,
  routeSpot,
  sheet,
  sheetButton,
  startRoute,
  stationSpot,
  waitForPlanner,
};
