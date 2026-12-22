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

    // Initially default layers -> no layers param in URL.
    expect(new URL(page.url()).searchParams.has('layers')).toBe(false);

    // Turn on "Radna mjesta" (jobs heatmap) -> layers param appears in URL.
    await page.locator('label[for="toggleJobsHeatmap"]').click();
    await expect.poll(() => new URL(page.url()).searchParams.get('layers')).toBe('jobs,rail,numbers');

    // Turn off default-on "Željeznica" and "Brojke na karti" -> only jobs remains.
    await page.locator('label[for="toggleReferenceRailProjects"]').click();
    await page.locator('label[for="toggleDemandLabels"]').click();
    await expect.poll(() => new URL(page.url()).searchParams.get('layers')).toBe('jobs');

    // Turn off "Radna mjesta" too -> all off => layers=none.
    await page.locator('label[for="toggleJobsHeatmap"]').click();
    await expect.poll(() => new URL(page.url()).searchParams.get('layers')).toBe('none');

    // Turn defaults back on -> layers param is removed cleanly.
    await page.locator('label[for="toggleReferenceRailProjects"]').click();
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
      rail: Boolean(document.getElementById('toggleReferenceRailProjects')?.checked),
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
});
