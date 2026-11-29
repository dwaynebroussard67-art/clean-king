import { defineConfig } from '@playwright/test';
import common from './playwright.config.mjs';

// Exercise the actual credential-free preview, with no provider fixture or submission endpoint.
const origin = 'http://localhost:3000';
export default defineConfig({
  testDir: './browser-preview', workers: 1,
  use: { ...common.use, baseURL: origin, serviceWorkers: 'block' },
  webServer: {
    command: 'npm run dev -- --hostname 127.0.0.1 --port 3000', url: origin + '/apply',
    reuseExistingServer: !process.env.CI, timeout: 120000,
    env: { LCJ_ARENA_PREVIEW: '1', VERCEL_ENV: '', NEXT_PUBLIC_SUPABASE_URL: '', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '',
      SUPABASE_SERVICE_ROLE_KEY: '', HIRING_SUPABASE_URL: '', HIRING_SUPABASE_PUBLISHABLE_KEY: '', HIRING_SUPABASE_SERVICE_ROLE_KEY: '',
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: '', TURNSTILE_SECRET_KEY: '', INTAKE_ENABLED: 'false', HIRING_REVIEW_ENABLED: 'false', HIRING_APPLICATIONS_ENABLED: 'false' },
  },
});
