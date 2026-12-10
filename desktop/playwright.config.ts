import { defineConfig } from '@playwright/test';

// Electron E2E: run `npm run build` first; specs launch the built app against a local fake kyara.games.
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  workers: 1,
  reporter: process.env.CI ? 'list' : 'line'
});
