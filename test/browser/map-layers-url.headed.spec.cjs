'use strict';

const { test, expect } = require('@playwright/test');
const { openPlanner, waitForPlanner } = require('./planner-ui.cjs');

test.describe('map layers URL synchronization', () => {
  test('toggling layers updates the URL, handles turning default layers off, and cleans up on default', async ({ page }) => {
    await openPlanner(page);
    await page.route('**/api/buildings/heatmap*', route => route.fulfill({ json: [] }));
    await page.route('**/api/transit/reference-project-geometry*', route => route.fulfill({
      json: { type: 'FeatureCollection', features: [] },
    }));

    // Expand "Slojevi karte" accordion so checkboxes are clickable.
    await page.locator('#controls summary').filter({ hasText: 'Slojevi karte' }).click();
    // The numbers above stations are switched under "Oznake na karti".
    await page.locator('#group-symbols summary').click();

    // Initially default layers -> no layers param in URL.
    expect(new URL(page.url()).searchParams.has('layers')).toBe(false);

    // Turn on "Radna mjesta" (jobs heatmap) -> layers param appears in URL.
    await page.locator('label[for="toggleJobsHeatmap"]').click();
    await expect.poll(() => new URL(page.url()).searchParams.get('layers')).toBe('jobs,rail,numbers');

    // Turn off default-on "Željeznica" and "Brojke na karti" -> only jobs remains.
    await page.locator('[data-network="rail"] [data-level="0"]').click();
    await page.locator('label[for="toggleDemandLabels"]').click();
    await expect.poll(() => new URL(page.url()).searchParams.get('layers')).toBe('jobs');

    // Turn off "Radna mjesta" too -> all off => layers=none.
    await page.locator('label[for="toggleJobsHeatmap"]').click();
    await expect.poll(() => new URL(page.url()).searchParams.get('layers')).toBe('none');

    // Turn defaults back on -> layers param is removed cleanly.
    await page.locator('[data-network="rail"] [data-level="1"]').click();
    await page.locator('label[for="toggleDemandLabels"]').click();
    await expect.poll(() => new URL(page.url()).searchParams.has('layers')).toBe(false);
  });

  test('opening a shared URL with ?layers= restores exact layers on and off', async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem('utp-language', 'hr');
        localStorage.setItem('voznjaReferenceRailVisible', '1');
      } catch (_) {}
    });
    const heatmapFields = [];
    await page.route('**/api/buildings/heatmap*', route => {
      const field = new URL(route.request().url()).searchParams.get('field');
      if (field) heatmapFields.push(field);
      return route.fulfill({ json: [] });
    });
    await page.route('**/api/transit/projects/rail-geometry*', route => route.fulfill({
      json: { type: 'FeatureCollection', features: [] },
    }));
    await page.route('**/api/terrain/tiles/**', route => route.fulfill({ status: 204, body: '' }));

    await page.goto('/transit.html?new=1&lang=hr&layers=jobs,relief', { waitUntil: 'load' });
    await waitForPlanner(page);

    await expect.poll(() => page.evaluate(() => ({
      jobs: Boolean(document.getElementById('toggleJobsHeatmap')?.checked),
      residents: Boolean(document.getElementById('togglePopulationHeatmap')?.checked),
      relief: Boolean(document.getElementById('toggleTerrainMap')?.checked),
      rail: EXISTING_NETWORKS.rail.level() > 0,
      numbers: Boolean(document.getElementById('toggleDemandLabels')?.checked),
      urlLayers: new URL(window.location.href).searchParams.get('layers'),
    }))).toEqual({
      jobs: true,
      residents: false,
      relief: true,
      rail: false,
      numbers: false,
      urlLayers: 'jobs,relief',
    });

    await expect.poll(() => heatmapFields.includes('jobs')).toBe(true);
  });

  test('toggling Razvojnost parcela updates URL, shows legend, and requests developability tiles', async ({ page }) => {
    const tileUrls = [];
    const tinyPng = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex',
    );
    await openPlanner(page);
    await page.route('**/api/parcels/ownership-developability/**', route => {
      tileUrls.push(route.request().url());
      return route.fulfill({ status: 200, contentType: 'image/png', body: tinyPng });
    });

    await page.locator('#controls summary').filter({ hasText: 'Slojevi karte' }).click();
    await expect(page.locator('#parcelDevelopabilityLegend')).toBeHidden();

    await page.locator('label[for="toggleParcelDevelopability"]').click();
    await expect(page.locator('#parcelDevelopabilityLegend')).toBeVisible();
    await expect.poll(() => new URL(page.url()).searchParams.get('layers')).toBe('developability,rail,numbers');
    await expect.poll(() => tileUrls.length).toBeGreaterThan(0);
  });

  test('toggling Javno zemljište updates URL and requests public-land tiles', async ({ page }) => {
    const tileUrls = [];
    const tinyPng = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex',
    );
    await openPlanner(page);
    await page.route('**/api/parcels/ownership-public-land/**', route => {
      tileUrls.push(route.request().url());
      return route.fulfill({ status: 200, contentType: 'image/png', body: tinyPng });
    });

    await page.locator('#controls summary').filter({ hasText: 'Slojevi karte' }).click();
    await page.locator('label[for="togglePublicLand"]').click();
    await expect.poll(() => new URL(page.url()).searchParams.get('layers')).toBe('public,rail,numbers');
    await expect.poll(() => tileUrls.length).toBeGreaterThan(0);
  });
});
