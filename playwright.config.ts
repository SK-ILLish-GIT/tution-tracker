import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3100';
const api = 'http://127.0.0.1:4100';

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    browserName: 'chromium',
    channel: process.env.PLAYWRIGHT_CHANNEL,
    timezoneId: 'America/Los_Angeles',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      cwd: 'apps/api',
      command: 'node --import tsx test/e2e-server.ts',
      url: `${api}/api/v1/health/ready`,
      env: { TZ: 'UTC', WEB_ORIGIN: baseURL },
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    },
    {
      command: 'node e2e/web.mjs',
      url: `${baseURL}/login`,
      env: { TZ: 'UTC', API_ORIGIN: api, NEXT_TELEMETRY_DISABLED: '1' },
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    },
  ],
});
