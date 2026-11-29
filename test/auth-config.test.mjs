import test from 'node:test';
import assert from 'node:assert/strict';
import { emailLoginEnabled, intakeConfigFrom } from '../lib/auth-config.mjs';
const env = {
  NODE_ENV: 'production', OPERATIONS_LIVE_ENABLED:'true',
  APP_ORIGIN: 'https://lcj.example.test',
  OWNER_EMAIL_LINK_ENABLED: 'true',
  INTAKE_ENABLED: 'true',
  NEXT_PUBLIC_SUPABASE_URL: 'https://db.example.test',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
  SUPABASE_SERVICE_ROLE_KEY: 'fixture',
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: 'site',
  TURNSTILE_SECRET_KEY: 'secret',
};
test('both operational switches require complete config and a canonical origin', () => {
  assert.equal(emailLoginEnabled({...env,OPERATIONS_LIVE_ENABLED:''}),false);
  assert.equal(intakeConfigFrom({...env,OPERATIONS_LIVE_ENABLED:''}),null);
  assert.ok(emailLoginEnabled(env));
  assert.ok(intakeConfigFrom(env));
  for (const origin of [
    'http://localhost',
    'http://elsewhere.test',
    env.APP_ORIGIN + '/',
    env.APP_ORIGIN + '/p',
    'bad',
  ]) {
    assert.equal(emailLoginEnabled({ ...env, APP_ORIGIN: origin }), false);
    assert.equal(intakeConfigFrom({ ...env, APP_ORIGIN: origin }), null);
  }
  assert.ok(emailLoginEnabled({ ...env, NODE_ENV: 'development', APP_ORIGIN: 'http://localhost:3000' }));
  assert.equal(intakeConfigFrom({ ...env, TURNSTILE_SECRET_KEY: '' }), null);
  assert.equal(emailLoginEnabled({ ...env, OWNER_EMAIL_LINK_ENABLED: 'false' }), false);
  assert.equal(intakeConfigFrom({ ...env, INTAKE_ENABLED: 'false' }), null);
});

test('preview credentials and public dummy challenges do not enable collection', () => {
  for (const f of [emailLoginEnabled, intakeConfigFrom]) assert.ok(!f({ ...env, VERCEL_ENV: 'preview' }));
  assert.equal(
    intakeConfigFrom({ ...env, TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA' }),
    null,
  );
  assert.equal(emailLoginEnabled({ ...env, SUPABASE_SERVICE_ROLE_KEY: '' }), false);
});
test('private keys and invalid Supabase URLs cannot be used by a user session', () => {
  for (const bad of [
    { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_fixture' },
    { NEXT_PUBLIC_SUPABASE_URL: 'not a URL' },
    { SUPABASE_SERVICE_ROLE_KEY: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY },
  ]) {
    assert.equal(emailLoginEnabled({ ...env, ...bad }), false);
    assert.equal(intakeConfigFrom({ ...env, ...bad }), null);
  }
});
