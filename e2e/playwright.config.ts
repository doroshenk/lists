import { defineConfig, devices } from '@playwright/test';

// A port of its own, so a dev server left running is not mistaken for the built app.
const url = 'http://localhost:4317';

export default defineConfig({
  testDir: 'src',
  use: { baseURL: url },
  projects: [{ name: 'android', use: { ...devices['Pixel 7'] } }],
  // The built app, because the service worker exists only in the build.
  webServer: {
    command: 'pnpm exec vite build && pnpm exec vite preview --port 4317 --strictPort',
    cwd: '../web',
    url,
    timeout: 120_000,
  },
});
