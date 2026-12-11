import { defineConfig, devices } from '@playwright/test';

// A port of its own, so a dev server left running is not mistaken for the built app.
const url = 'http://localhost:4317';

export default defineConfig({
  testDir: 'src',
  // Those run against dev, with playwright.dev.config.ts.
  testIgnore: '**/e2e/src/dev/**',
  // Requests that go through a service worker can get past the pretend backend in src/app.ts.
  use: { baseURL: url, serviceWorkers: 'block' },
  projects: [
    { name: 'android', use: { ...devices['Pixel 7'] } },
    {
      name: 'iphone',
      use: { ...devices['iPhone 15'] },
      // Playwright can only take Chromium's service workers offline.
      testIgnore: ['**/e2e/src/dev/**', 'offline-shell.spec.ts'],
    },
  ],
  // The built app, because the service worker exists only in the build.
  webServer: {
    command: 'pnpm exec vite build && pnpm exec vite preview --port 4317 --strictPort',
    cwd: '../web',
    url,
    timeout: 120_000,
  },
});
