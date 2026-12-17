// Playwright config for the planner's headed browser suite. It builds the Zagreb pack into its own
// folder, pointed at a made-up API host that the specs answer (planner-ui.cjs), and serves it with
// no caching on its own port. No backend is needed, and none is reached.
// Run from test/browser: PLAYWRIGHT_HEADED_SUITE=1 PLAYWRIGHT_CHANNEL=chrome npx playwright test --project=headed
const { defineConfig, devices } = require('@playwright/test');
const path = require('node:path');
const { enableBackgroundChromium } = require('./background-chromium.cjs');

// Headed runs open their windows behind the active app instead of taking focus (macOS).
enableBackgroundChromium();
const TEST_PORT = process.env.PLAYWRIGHT_PORT || '9331';
const repoRoot = path.resolve(__dirname, '../..');
const channel = process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {};
// The build bakes its API addresses into deployment-config.generated.js, so the test build gets
// the mocked host; it goes to its own folder so the dev server's dist/ keeps the real ones.
const testBuild = [
  'TRANSIT_DIST_DIR=test/browser/dist',
  'TRANSIT_API_BASE_URL=http://mocked.planner.test/api',
  'TRANSIT_VALHALLA_ISOCHRONE_URL=http://mocked.planner.test/isochrone',
].join(' ');

module.exports = defineConfig({
  testDir: './',
  testMatch: /\.spec\.cjs$/,
  fullyParallel: true,
  reporter: 'list',
  use: { baseURL: `http://localhost:${TEST_PORT}`, screenshot: 'only-on-failure' },
  projects: [
    // Present only when asked for, so a plain `playwright test` never opens windows.
    ...(process.env.PLAYWRIGHT_HEADED_SUITE ? [{
      name: 'headed',
      testMatch: /\.headed\.spec\.cjs$/,
      use: { ...devices['Desktop Chrome'], headless: false, viewport: { width: 1280, height: 800 }, ...channel },
    }] : []),
  ],
  webServer: {
    command: `${testBuild} npm run build:zagreb --silent && TRANSIT_DIST_DIR=test/browser/dist PORT=${TEST_PORT} node scripts/serve.mjs`,
    cwd: repoRoot,
    url: `http://localhost:${TEST_PORT}/transit.html`,
    reuseExistingServer: false,
    timeout: 180000,
  },
});
