import { defineConfig, devices } from '@playwright/test';

// The nightly run against the real dev site. It needs AWS credentials for the dev account.
export default defineConfig({
  testDir: 'src/dev',
  // Traces and screenshots would hold a test user's session.
  use: { baseURL: 'https://dev.lists.doroshenk.com', trace: 'off', screenshot: 'off' },
  projects: [
    { name: 'android', use: { ...devices['Pixel 7'] } },
    { name: 'iphone', use: { ...devices['iPhone 15'] } },
  ],
  retries: 1,
  reporter: 'list',
});
