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
    const mid = async button => button.evaluate(el => {
      const { top, height } = el.getBoundingClientRect();
      return top + height / 2;
    });
    expect(await mid(copy)).toBe(await mid(menu));
    expect(await mid(close)).toBe(await mid(menu));
    if (width > 768) expect(await mid(page.locator('#toggleMapActions'))).toBe(await mid(menu));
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
      expect(await mid(sidebar.locator('#toggleControls'))).toBe(await mid(close));
      await expect.poll(async () => {
        const bar = await page.locator('#mapActionToolbar').boundingBox();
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
  const scale = page.locator('.leaflet-control-scale');
  const top = (await toggle.boundingBox()).y;
  const rows = await key.boundingBox();
  const legendBox = await legend.boundingBox();
  const scaleBox = await scale.boundingBox();
  expect(rows.y + rows.height).toBeLessThanOrEqual(top);
  expect(scaleBox.x).toBeGreaterThanOrEqual(legendBox.x + legendBox.width);
  await toggle.click();
  await expect(key).toBeHidden();
  expect((await toggle.boundingBox()).y).toBe(top);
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
  await page.evaluate(() => {
    document.getElementById('plannerCabHint').classList.remove('hidden');
    project.stations[0].markerLayer.getElement().click();
  });
  await expect(page.locator('#plannerCabHint')).toBeHidden();
  const sheet = page.locator('#selectionSheet');
  await expect(sheet).toContainText('Trasa 1 (1000 mm, površina)');
  await expect(sheet).toContainText('5,0 mil. EUR');
  await expect(sheet).not.toContainText(/Stations|Track 1|Metre gauge|surface/);
  await expect(sheet.locator('.popup-minimize')).toHaveCount(0);
  await expect(sheet.locator('.sel-walk-picker')).toHaveCount(0);
  // Clicking the walking time in the station dialog opens the sidebar's Catchment section and highlights it.
  await page.locator('#toggleControls').click();
  await expect(page.locator('#controls')).toHaveClass(/collapsed/);
  await sheet.locator('.sel-walk-link').click();
  await expect(page.locator('#controls')).not.toHaveClass(/collapsed/);
  await expect(page.locator('#group-doseg')).toHaveJSProperty('open', true);
  await expect(page.locator('#catchmentControls')).toHaveClass(/b-setting-highlight/);
  // Sidebar starts full height, has no "Sakrij obje"/"Prikaži obje", and simulation play/pause icon toggles without expanding.
  const controlsHeight = (await page.locator('#controls').boundingBox()).height;
  expect(controlsHeight).toBeGreaterThanOrEqual(750);
  await expect(page.locator('#bothNetworks')).toHaveCount(0);
  await page.locator('#group-simulation summary').click();
  await expect(page.locator('#group-simulation')).toHaveJSProperty('open', false);
  await page.locator('#toggleSimPlayPause').click();
  await expect(page.locator('#group-simulation')).toHaveJSProperty('open', false);
  await expect(page.locator('#toggleTimeFlow')).not.toBeChecked();
  await page.locator('#toggleSimPlayPause').click();
  await expect(page.locator('#group-simulation')).toHaveJSProperty('open', false);
  await expect(page.locator('#toggleTimeFlow')).toBeChecked();
  const parcels = sheet.locator('.sel-station-parcels');
  await expect(parcels).toContainText('Suvlasnika12');
  await expect(parcels).toContainText('Ukupno parcela15');
  await parcels.getByRole('button', { name: 'Površina' }).click();
  await expect(parcels).toContainText('4.589 m²');
  await expect(parcels).toContainText('Suvlasnika12');
  await parcels.getByRole('button', { name: 'Broj' }).click();
  await expect(parcels).not.toContainText('m²');
  const stats = sheet.locator('details.sel-catchment-group:last-child');
  await expect(stats).toHaveJSProperty('open', true);
  expect((await sheet.locator('.sel-revenue').boundingBox()).y).toBeLessThan((await stats.boundingBox()).y);
  expect(await parcels.locator('[aria-pressed=true]').evaluate(button => {
    const center = el => el.getBoundingClientRect().y + el.getBoundingClientRect().height / 2;
    return center(button) - center(button.parentElement);
  })).toBe(0);
  await expect(sheet).not.toContainText('Poznato vlasništvo');
  await stats.locator('summary').click();
  await expect(parcels).toBeHidden();
  await stats.locator('summary').click();
  await expect(parcels).toBeVisible();
  expect(calls).toBe(1);
  await page.locator('#openInfoModal').click();
  await expect(page.locator('#parcelHelp')).toContainText('Poznato vlasništvo za 15 / 15 parcela.');
  await expect(page.locator('#parcelHelp')).toContainText('Kako se računaju parcele');
  await page.locator('#closeInfoModal').click();
  // Closing the station dialog leaves the revenue HUD centred over the visible map (left of the open sidebar).
  await sheet.locator('.popup-close').click();
  await expect(sheet).toBeHidden();
  await page.evaluate(() => {
    const hud = document.getElementById('revenueHud');
    hud.textContent = '💰 334 EUR';
    hud.classList.remove('hidden');
  });
  const [hudBox, sidebarBox] = await Promise.all([
    page.locator('#revenueHud').boundingBox(),
    page.locator('#controls').boundingBox(),
  ]);
  expect(Math.abs((hudBox.x + hudBox.width / 2) - sidebarBox.x / 2)).toBeLessThan(15);
});

test('shared prices reopen without changing the saved project or local prices', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async url => { window.copiedUrl = url; } },
  }));
  await openSaved(page, '&structures=1');
  // Local prices follow a station's index. Shared links retain track and chainage.
  const station = page.locator('.civil-objects-cost[data-key="station|0"], .civil-objects-cost[data-key*="|station|"]').first();
  await expect(station).toHaveAttribute('data-key', 'station|0');
  const surface = page.locator('.civil-objects-cost[data-key="1|at-grade"]');
  const edit = async (target, price) => {
    await target.click();
    const input = page.locator('.civil-objects-cost-input');
    await input.fill(price);
    await input.press('Enter');
  };
  await edit(station, '7.5');
  await edit(surface, '12');
  await expect(page.locator('#copyCivilObjectsLink')).toHaveAttribute('aria-disabled', 'false');
  await page.locator('#copyCivilObjectsLink').click();
  const url = await page.evaluate(() => window.copiedUrl);
  expect(url).toContain('%7Cstation%7C');
  expect(url).toContain('1%7Cat-grade=12000000');
  const expected = await page.locator('#sumCost').innerText();
  await edit(station, '9');
  await page.goto(url);
  await expect(station).toHaveAttribute('data-cost', '7500000');
  await expect(surface).toHaveAttribute('data-cost', '12000000');
  const key = await station.getAttribute('data-key');
  expect(key).toMatch(/^1\|station\|\d+$/);
  expect(new URLSearchParams(new URL(url).hash.slice(1)).get(key)).toBe('7500000');
  await page.reload();
  await expect(station).toBeVisible();
  expect(await page.evaluate(() => sharedPrices.overrides)).toEqual({ [key]: 7500000, '1|at-grade': 12000000 });
  await expect(station).toHaveAttribute('data-key', key);
  await expect(station).toHaveAttribute('data-cost', '7500000');
  await expect(page.locator('#elevationDock.is-editable')).toBeVisible();
  expect(await page.evaluate(() => project.stations[0].cost)).toBe(7500000);
  await expect(page.locator('#sumCost')).toHaveText(expected);
  await edit(station, '8');
  expect(page.url()).toContain('=8000000');
  await page.locator('#closeCivilObjects').click();
  expect(new URL(page.url()).hash).toBe('');
  await page.goto('/transit.html?project=88&lang=hr&structures=1');
  await expect(station).toHaveAttribute('data-key', 'station|0');
  await expect(station).toHaveAttribute('data-cost', '9000000');
});

test.describe('phone controls', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('phone controls have touch targets and explain disabled tools on tap', async ({ page }) => {
    await openPlanner(page);
    const menu = page.locator('#toggleControls');
    if (await menu.getAttribute('aria-expanded') === 'true') await menu.click();
    for (const selector of ['#simSpeedDown', '#simSpeedUp', '#toggleMapActions', '.track-level-legend-toggle']) {
      const box = await page.locator(selector).boundingBox();
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    if (await page.locator('#mapActionPanel').isHidden()) {
      await page.locator('#toggleMapActions').tap();
    }
    const station = page.locator('#toggleStationPlacement');
    await expect(station).toBeDisabled();
    const box = await station.boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('.toast').last()).toContainText('Nacrtajte prvo trasu.');
    await openSaved(page, '');
    await page.locator('#toggleMapActions').tap();
    if (await menu.getAttribute('aria-expanded') === 'false') await menu.tap();
    await expect(page.locator('.sidebar-tab').first()).toBeVisible();
    await page.locator('.sidebar-tab').first().scrollIntoViewIfNeeded();
    expect((await menu.boundingBox()).y).toBe(10);
    await expect(page.locator('[data-del-track-id]').first().locator('svg')).toBeVisible();
    for (const tab of await page.locator('.sidebar-tab').all()) {
      expect((await tab.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
  });
});
