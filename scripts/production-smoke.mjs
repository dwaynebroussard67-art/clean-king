// Probe actual next start responses. Complete synthetic configuration, no live provider requests.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import assert from 'node:assert/strict';
const settings = {
  NODE_ENV: 'production', OPERATIONS_LIVE_ENABLED:'true',
  VERCEL_ENV: 'production',
  APP_ORIGIN: 'https://synthetic.example',
  DEMO_WORKSPACE_ENABLED: 'true',
  INTAKE_ENABLED: 'true',
  OWNER_EMAIL_LINK_ENABLED: 'true',
  REFERRALS_ENABLED: 'true',
  OWNER_ASSISTANT_ENABLED: 'false',
  HIRING_REVIEW_ENABLED: 'false',
  HIRING_APPLICATIONS_ENABLED: 'false',
  HIRING_CONTACT_EMAIL: '',
  HIRING_SUPABASE_URL: '', HIRING_SUPABASE_PUBLISHABLE_KEY: '', HIRING_SUPABASE_SERVICE_ROLE_KEY: '',
  LCJ_ARENA_PREVIEW: '1', // must do nothing in production
  APPLICATION_EMAIL_NOTIFICATIONS_ENABLED: 'false',
  NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
  SUPABASE_SERVICE_ROLE_KEY: 'synthetic',
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: 'synthetic',
  TURNSTILE_SECRET_KEY: 'synthetic',
  CRON_SECRET: '',
  RESEND_API_KEY: '',
  ANTHROPIC_API_KEY: '',
};
async function smoke(enabled, partialHiring = false) {
  const socket = createServer();
  await new Promise((ok, fail) => socket.once('error', fail).listen(0, '127.0.0.1', ok));
  const port = socket.address().port;
  await new Promise((ok) => socket.close(ok));
  const env = {
    ...process.env,
    ...settings,
    ...(partialHiring ? { HIRING_SUPABASE_URL: 'https://hiring.example.test' } : {}),
    ...(!enabled ? { OWNER_EMAIL_LINK_ENABLED: 'false', INTAKE_ENABLED: 'false' } : {}),
  };
  const child = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)],
    { env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const exit = once(child, 'exit');
  let ready = '';
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Production smoke server not ready')), 30000);
      child.stdout.on('data', (b) => {
        ready = (ready + b).slice(-1024);
        if (ready.includes('Ready in')) {
          clearTimeout(timer);
          resolve();
        }
      });
      child.stderr.resume();
      exit.then(() => {
        clearTimeout(timer);
        reject(Error('Server stopped'));
      }, reject);
    });
    const get = (p, o) => fetch(`http://127.0.0.1:${port}${p}`, o),
      post = {
        method: 'POST',
        headers: { origin: env.APP_ORIGIN, 'content-type': 'application/json' },
        body: '{}',
      };
    const login = await get('/owner/login');
    assert.equal(login.status, 200);
    assert.equal((await login.text()).includes('Send sign-in link'), enabled);
    assert.match(login.headers.get('cache-control'), /no-store/);
    assert.equal((await get('/api/intake', post)).status, enabled ? 400 : 503);
    const careers = await (await get('/apply')).text();
    assert.equal(careers.includes('name="firstName"'), enabled && !partialHiring);
    assert.doesNotMatch(careers, /Preview only\. Try the application/);
    if (partialHiring) {
      // Quotes keep their independent switch; a staged hiring binding never diverts applications to operations.
      assert.match(await (await get('/quote')).text(), /name="email"/);
      const body = JSON.stringify({ kind:'application', formLanguage:'en', token:'synthetic', requestId:crypto.randomUUID(),
        data:{ firstName:'Example', phone:'2255550100', area:'Example town', shifts:['days'], transportation:'yes', languages:['en'], smsConsent:false } });
      assert.equal((await get('/api/hiring/apply', { ...post, body })).status, 503);
      const shared = await get('/api/intake', { ...post, body });
      assert.equal(shared.status, 503);
      assert.equal((await shared.json()).error, 'Applications unavailable.');
      return;
    }
    if (enabled) {
      const scan = await get('/crew/scan', { redirect: 'manual' });
      assert.equal(scan.status, 307);
      assert.equal(scan.headers.get('location'), '/crew/login');
      for (const p of ['/workspace', '/pitch', '/INVESTOR_PITCH.md', '/pitch/audio/durations.json'])
        assert.equal((await get(p)).status, 404, p);
      const home = await (await get('/')).text();
      assert.doesNotMatch(home, /href="\/workspace"/);
      for (const p of ['/onboard', '/crew/activate'])
        assert.match((await get(p)).headers.get('cache-control') || '', /no-store/, p);
      const h = await get('/api/health');
      assert.equal(h.status, 200);
      assert.equal(await h.text(), '');
      for (const p of ['/api/jobs/retention', '/api/jobs/application-notifications'])
        assert.equal((await get(p)).status, 401);
      assert.equal((await get('/api/owner/onboarding/reveal', post)).status, 401);
      assert.equal((await get('/api/owner/assistant', post)).status, 503);
      assert.deepEqual(await (await get('/api/bubbles/status')).json(),{live:false});
      assert.equal((await get('/api/bubbles',post)).status,503);
      assert.match(await (await get('/owner/assistant')).text(),/Owner connection not configured here/);
    }
  } finally {
    child.kill('SIGTERM');
    await exit;
  }
}
await smoke(false);
await smoke(true);
await smoke(true, true);
console.log(
  'Production: closed defaults, opt-in intake/login, authenticated scan, private surfaces and protected jobs verified.',
);
