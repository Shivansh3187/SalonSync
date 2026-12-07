const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({
  testDir: 'test',
  testMatch: '**/*.spec.js',
  workers: 1,
  timeout: 60000,
  expect: { timeout: 12000 },
  use: {
    baseURL: process.env.APP_ORIGIN || 'http://localhost:8080',
    viewport: { width: 1440, height: 1000 },
    headless: true,
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
    trace: 'retain-on-failure',
  },
  reporter: 'list',
});
