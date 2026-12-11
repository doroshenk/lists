import { defineConfig, devices } from '@playwright/test';

// These have no browser, so one run of them is enough.
const API_TESTS = 'authorization.spec.ts';

// The nightly run against the real dev site. It needs AWS credentials for the dev account.
export default defineConfig({
  testDir: 'src/dev',
  // Traces and screenshots would hold a test user's session.
  use: { baseURL: 'https://dev.lists.doroshenk.com', trace: 'off', screenshot: 'off' },
  projects: [
    { name: 'api', testMatch: API_TESTS },
    { name: 'android', testIgnore: API_TESTS, use: { ...devices['Pixel 7'] } },
    { name: 'iphone', testIgnore: API_TESTS, use: { ...devices['iPhone 15'] } },
  ],
  retries: 1,
  reporter: 'list',
});
