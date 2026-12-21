const { test, expect } = require('./fixtures.cjs');
const { openPlanner, waitForPlanner } = require('./planner-ui.cjs');

const polygon = { type: 'Polygon', coordinates: [[[15.95, 45.8], [15.96, 45.8], [15.96, 45.81], [15.95, 45.8]]] };
const tracks = [45.8, 45.81].map(lat => ({
  gauge: 'g1000', latlngs: [[lat, 15.94], [lat, 15.96]], levels: [0, 0],
}));

async function openSaved(page, query) {
  await openPlanner(page);
  await page.route('**/api/transit/projects/88', route => route.fulfill({ json: {
    id: 88, author_name: 'Fixture', metrics_status: 'ready',
    project_data: {
      version: 15, walkMinutes: 10, tracks, lines: [], transferLinks: [],
      stations: [{ trackIndex: 0, latlng: [45.8, 15.95], stationType: 'normal' }],
    },
    computed_data: { stations: [{ catchmentPolygon: polygon, population: 1200, jobs: 600 }] },
  } }));
  await page.goto('/transit.html?project=88&lang=hr' + query);
  await waitForPlanner(page);
  await page.waitForFunction(() => project.stations.length === 1);
}

for (const width of [1280, 390]) {
  test('structures link reopens the second editable profile at ' + width + ' px', async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async url => { window.copiedUrl = url; } },
    }));
    await openSaved(page, '&structures=2');
    const panel = page.locator('#civilObjectsPanel');
    const dock = page.locator('#elevationDock.is-editable');
    const copy = page.locator('#copyCivilObjectsLink');
    const close = page.locator('#closeCivilObjects');
    const menu = page.locator('#toggleControls.floating');
    await expect(panel).toBeVisible();
    await expect(dock).toBeVisible();
    await expect(menu).toBeVisible();
    await expect.poll(async () => (await menu.boundingBox()).x + (await menu.boundingBox()).width)
      .toBeLessThan((await panel.boundingBox()).x);
    expect((await copy.boundingBox()).x).toBeLessThan((await close.boundingBox()).x);
    await copy.click();
    const url = new URL(await page.evaluate(() => window.copiedUrl));
    expect(Object.fromEntries(url.searchParams)).toEqual({ project: '88', lang: 'hr', structures: '2' });
    await close.click();
    await expect(panel).toBeHidden();
    expect(new URL(page.url()).searchParams.has('structures')).toBe(false);
    await page.goto(url.href);
    await expect(panel).toBeVisible();
    await expect(dock).toBeVisible();
    expect(await page.evaluate(() => elevationDockTargetTrack() === project.tracks[1])).toBe(true);
    if (width > 768) {
      await expect.poll(() => page.evaluate(() => {
        const point = map.latLngToContainerPoint(L.latLngBounds(project.tracks[1].latlngs).getCenter());
        return point.y < document.getElementById('elevationDock').getBoundingClientRect().top;
      })).toBe(true);
      await menu.click();
      const sidebar = page.locator('#controls');
      await expect(sidebar).not.toHaveClass(/collapsed/);
      await expect.poll(async () => {
        const bar = await page.locator('.work-bar').boundingBox();
        return bar.x + bar.width - (await sidebar.boundingBox()).x;
      }).toBeLessThan(0);
    }
  });
}

test('legend starts open and switching modes respects a collapsed key', async ({ page }) => {
  await openPlanner(page);
  const legend = page.locator('#trackLevelLegend');
  const key = page.locator('#trackLevelKey');
  const toggle = legend.locator('.track-level-legend-toggle');
  await expect(key).toBeVisible();
  await expect(legend.locator('[data-mode=structure]')).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(key).toBeHidden();
  await legend.locator('[data-mode=grade]').click();
  await expect(legend.locator('[data-mode=grade]')).toHaveAttribute('aria-pressed', 'true');
  await expect(key).toBeHidden();
  await toggle.click();
  await expect(key).toContainText('Uspon');
  await key.locator('[data-flip]').click();
  await expect(key).toContainText('Prema km');
});

test('Croatian station details fetch parcels on inspection and change units locally', async ({ page }) => {
  let calls = 0;
  page.on('request', request => {
    if (request.url().endsWith('/transit/station-parcels')) calls++;
  });
  await openSaved(page, '&structures=99');
  await page.route('**/api/transit/station-parcels', route => {
    expect(route.request().postDataJSON().polygon).toEqual(polygon);
    const total = { count: 15, areaM2: 4589 };
    return route.fulfill({ json: {
      all: total, upToFive: total, upToThree: total, sole: total, individuals: total,
      public: { count: 0, areaM2: 0 }, companies: { count: 0, areaM2: 0 },
      distinctOwners: 12, estimated: false, covered: 15,
    } });
  });
  await expect(page.locator('#civilObjectsPanel')).toBeHidden();
  expect(calls).toBe(0);
  await page.evaluate(() => project.stations[0].markerLayer.getElement().click());
  const sheet = page.locator('#selectionSheet');
  await expect(sheet).toContainText('Trasa 1 (1000 mm, površina)');
  await expect(sheet).toContainText('5,0 mil. EUR');
  await expect(sheet).not.toContainText(/Stations|Track 1|Metre gauge|surface/);
  const parcels = sheet.locator('.sel-station-parcels');
  await expect(parcels).toContainText('Suvlasnika12');
  await expect(parcels).toContainText('Ukupno parcela15');
  await parcels.getByRole('button', { name: 'Površina' }).click();
  await expect(parcels).toContainText('4.589 m²');
  await expect(parcels).toContainText('Suvlasnika12');
  await parcels.getByRole('button', { name: 'Broj' }).click();
  await expect(parcels).not.toContainText('m²');
  expect(calls).toBe(1);
});
