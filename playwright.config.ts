import { defineConfig } from '@playwright/test';

// Vite allows one dev server per project, so a running `npm run dev` is reused (set PW_PORT if it is not on 5173).
const PORT = Number(process.env.PW_PORT) || 5173;

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  // One browser at a time: every test loads the on-device models, which is CPU heavy.
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}/`,
    // Uses an installed browser; set PW_CHANNEL=chrome (or chromium after `npx playwright install chromium`).
    channel: process.env.PW_CHANNEL || 'msedge',
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    permissions: ['camera', 'microphone'],
    launchOptions: {
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
    },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
