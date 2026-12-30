import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';
import { ORIGIN, PORT, REVIEWER, SECRET } from './tests/browser/env';

// Runs through pnpm test:browser, which builds the dashboard and gives it a throwaway database.
if (!process.env.DATABASE_URL) throw new Error('Run these with pnpm test:browser.');

export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // A test that only sometimes passes is broken, so nothing is tried again.
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  // Chrome itself, because the Chromium that Playwright brings can't play MP4s.
  use: { baseURL: ORIGIN, channel: 'chrome', trace: 'retain-on-failure', timezoneId: 'America/New_York', locale: 'en-US' },
  webServer: {
    command: `next start --hostname 127.0.0.1 --port ${PORT}`, url: `${ORIGIN}/auth/login`, stdout: 'ignore', stderr: 'pipe',
    env: {
      DATABASE_URL: process.env.DATABASE_URL, DASHBOARD_URL: ORIGIN, AUTH_SECRET: SECRET, TOKEN_KEY: 'a'.repeat(64), CRON_SECRET: 'test',
      UPLOAD_DIRECTORY: join(tmpdir(), 'glacier-test-uploads'), MEDIA_URL: `${ORIGIN}/media`,
      // Turns sign-in on. Google itself is never reached.
      GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'test', ADMIN_EMAIL: 'admin@studio.test', REVIEWER_EMAIL: REVIEWER.email, REVIEWER_PASSWORD: REVIEWER.password,
    },
  },
});
