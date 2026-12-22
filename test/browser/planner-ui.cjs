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
  await page.route('**/api/transit/station-catchment', route => route.fulfill({
    json: { catchmentPolygon: null, catchmentPopulation: 1200, catchmentJobs: 600 },
  }));
  // No named road nearby: stations get their generic serial name.
  await page.route('**/api/roads?*', route => route.fulfill({ json: { type: 'FeatureCollection', features: [] } }));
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

// Page coordinates of a spot given as fractions of the map, checked to be bare map: a spot under
// a panel would test the panel, not the map. A route's own hit strip counts as map.
async function mapSpot(page, fx, fy) {
  const spot = await page.evaluate(([x, y]) => {
    const rect = map.getContainer().getBoundingClientRect();
    const point = { x: rect.left + rect.width * x, y: rect.top + rect.height * y };
    const element = document.elementFromPoint(point.x, point.y);
    const blockedBy = element?.closest('#mapActionToolbar, #elevationDock, #selectionSheet, .leaflet-control, .toast, .drawing-toolbar')
      || (element?.closest('#map') ? null : element);
    return { ...point, blockedBy: blockedBy ? (blockedBy.id || String(blockedBy.className) || blockedBy.tagName) : null };
  }, [fx, fy]);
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
  return page.evaluate(([index, fraction]) => {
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
  }, [trackIndex, t]);
}

// The screen point of a route's node.
function nodeSpot(page, trackIndex, vertexIndex) {
  return page.evaluate(([index, vertex]) => {
    const rect = map.getContainer().getBoundingClientRect();
    const point = map.latLngToContainerPoint(project.tracks[index].latlngs[vertex]);
    return { x: rect.left + point.x, y: rect.top + point.y };
  }, [trackIndex, vertexIndex]);
}

function stationSpot(page, stationIndex) {
  return page.evaluate(index => {
    const rect = map.getContainer().getBoundingClientRect();
    const point = map.latLngToContainerPoint(project.stations[index].latlng);
    return { x: rect.left + point.x, y: rect.top + point.y };
  }, stationIndex);
}

async function drag(page, from, to, steps = 8) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps });
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

async function openTools(page) {
  if (await page.locator('#mapActionPanel').isHidden()) await page.locator('#toggleMapActions').click();
  await expect(page.locator('#toggleTrackDrawing')).toBeVisible();
}

async function closeTools(page) {
  if (await page.locator('#mapActionPanel').isVisible()) await page.locator('#toggleMapActions').click();
  await expect(page.locator('#mapActionPanel')).toBeHidden();
}

const barButton = (page, id) => page.locator(`#workBarActions [data-work-action="${id}"]`);

// Opens the unified top row, activates track drawing if not already active, and selects the gauge toggle.
async function startRoute(page, gauge = 'g1435') {
  await openTools(page);
  if (await page.evaluate(() => currentMode) !== 'drawLine') {
    await page.locator('#toggleTrackDrawing').click();
  }
  await expect(page.locator('#workBarActions')).toBeVisible();
  await barButton(page, `gauge:${gauge}`).click();
}

// The default route: three points across the middle of the map.
const ROUTE = [[0.2, 0.5], [0.38, 0.54], [0.56, 0.5]];

// Draws a route with the mouse and finishes it with the top row, then leaves the editing that
// finishing opens. Returns the route's index.
async function drawRoute(page, spots = ROUTE, { gauge = 'g1435', leaveEdit = true } = {}) {
  const before = (await plannerState(page)).tracks.length;
  await startRoute(page, gauge);
  for (const [fx, fy] of spots) await clickMap(page, fx, fy);
  await expect(barButton(page, 'finish')).toBeEnabled();
  await barButton(page, 'finish').click();
  await expect.poll(() => page.evaluate(() => currentMode)).toBe('edit');
  if (leaveEdit) {
    await barButton(page, 'done').click();
    await expect(page.locator('#workBarActions')).toBeHidden();
  }
  await expect.poll(async () => (await plannerState(page)).tracks.length).toBe(before + 1);
  return before;
}

// Places a normal station via "＋ Stanica" (or a depot at a track end node).
async function placeStation(page, trackIndex, t, type = 'normal') {
  const before = (await plannerState(page)).stations.length;
  if (type === 'depot') {
    if (await page.evaluate(() => currentMode) !== 'explore') {
      await page.keyboard.press('Escape');
    }
    const trackLen = await page.evaluate(idx => project.tracks[idx]?.latlngs?.length || 0, trackIndex);
    const vertexIndex = t >= 0.5 ? Math.max(0, trackLen - 1) : 0;
    const spot = await nodeSpot(page, trackIndex, vertexIndex);
    await page.mouse.click(spot.x, spot.y);
    await page.locator('.map-ctx-btn[data-ctx-action="add-depot"]').click();
  } else {
    await openTools(page);
    if (await page.evaluate(() => currentMode) !== 'placeStation') {
      await page.locator('#toggleStationPlacement').click();
    }
    const spot = await routeSpot(page, trackIndex, t);
    await page.mouse.click(spot.x, spot.y);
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
  nodeSpot,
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
