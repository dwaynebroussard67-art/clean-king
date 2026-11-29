import { defineConfig } from '@playwright/test';
import common from './playwright.config.mjs';

// The browser sees a secure origin; the spec relays it only to a loopback production build.
// The preload stands in for server-side providers. Nothing in the deployed app imports it.
const origin = 'https://127.0.0.1:3102';
export default defineConfig({
  testDir: './browser-hiring', workers: 1, timeout: 30000,
  use: { ...common.use, baseURL: origin, serviceWorkers: 'block' },
  webServer: {
    command: 'node --require ./scripts/fixtures/hiring-browser-providers.cjs node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3102',
    url: 'http://127.0.0.1:3102/owner/hiring', reuseExistingServer: false,
    env: { NODE_ENV:'production', VERCEL_ENV:'production', APP_ORIGIN:origin, HIRING_REVIEW_ENABLED:'true', HIRING_REFERRALS_ENABLED:'true', OWNER_ASSISTANT_ENABLED:'true', VAULT_KEK_CURRENT:'1', VAULT_KEK_V1:Buffer.alloc(32,7).toString('base64'), HIRING_APPLICATIONS_ENABLED:'true', HIRING_CONTACT_EMAIL:'careers@example.test',
      HIRING_SUPABASE_URL:'https://lcj-browser-fixture.supabase.co', HIRING_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_hiring', HIRING_SUPABASE_SERVICE_ROLE_KEY:'fixture-hiring-service',
      NEXT_PUBLIC_SUPABASE_URL:'https://separate-ops-fixture.supabase.co', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_ops', SUPABASE_SERVICE_ROLE_KEY:'fixture-ops-service',
      NEXT_PUBLIC_TURNSTILE_SITE_KEY:'fixture-site', TURNSTILE_SECRET_KEY:'fixture-turnstile-secret', INTAKE_ENABLED:'false', REFERRALS_ENABLED:'false', OWNER_EMAIL_LINK_ENABLED:'false' },
  },
});
