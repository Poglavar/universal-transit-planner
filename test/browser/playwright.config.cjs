// Playwright config for the planner's headed browser suite. It builds the Zagreb pack and serves
// dist/ with no caching on its own port; specs mock every API host, so no backend is needed.
// Run from test/browser: PLAYWRIGHT_HEADED_SUITE=1 PLAYWRIGHT_CHANNEL=chrome npx playwright test --project=headed
const { defineConfig, devices } = require('@playwright/test');
const path = require('node:path');
const { enableBackgroundChromium } = require('./background-chromium.cjs');

// Headed runs open their windows behind the active app instead of taking focus (macOS).
enableBackgroundChromium();
const TEST_PORT = process.env.PLAYWRIGHT_PORT || '9331';
const repoRoot = path.resolve(__dirname, '../..');
const channel = process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {};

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
    command: `npm run build:zagreb --silent && PORT=${TEST_PORT} node scripts/serve.mjs`,
    cwd: repoRoot,
    url: `http://localhost:${TEST_PORT}/transit.html`,
    reuseExistingServer: false,
    timeout: 180000,
  },
});
