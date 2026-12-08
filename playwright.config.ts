import fs from 'node:fs';
import { defineConfig } from '@playwright/test';

const CUSTOM_CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:3000',
    launchOptions:
      CUSTOM_CHROMIUM && fs.existsSync(CUSTOM_CHROMIUM) ? { executablePath: CUSTOM_CHROMIUM } : {},
  },
  webServer: [
    {
      command: 'pnpm exec tsx infra/scripts/e2e-backend-server.ts',
      url: 'http://localhost:3333/health',
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: 'pnpm --filter @san/dashboard start',
      url: 'http://localhost:3000/login',
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
