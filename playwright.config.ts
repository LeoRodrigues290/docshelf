import { defineConfig, devices } from '@playwright/test';

const PORT = 8799;
const STATE_DIR = '.wrangler/e2e';

// The suite runs against the production build served by the real Functions, D1 and R2 runtime.
const startServer = [
  `rm -rf ${STATE_DIR}`,
  `npx wrangler d1 migrations apply docshelf-db --local --config wrangler.local.toml --persist-to ${STATE_DIR}`,
  `npm run serve:local -- --port ${PORT} --persist-to ${STATE_DIR}`,
].join(' && ');

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'], viewport: { width: 375, height: 812 } } },
  ],
  webServer: {
    command: startServer,
    url: `http://localhost:${PORT}`,
    timeout: 60_000,
    reuseExistingServer: false,
    env: { WRANGLER_HIDE_BANNER: 'true' },
  },
});
