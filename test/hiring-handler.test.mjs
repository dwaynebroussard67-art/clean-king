import test from 'node:test';
import assert from 'node:assert/strict';
import { createHiringHandler } from '../lib/server/hiring-handler.mjs';
import { hiringReviewConfig, hiringIntakeConfig, privateHiringSelected } from '../lib/hiring-config.mjs';
import { arenaPreviewEnabled } from '../lib/preview-gate.mjs';
import { intakeConfigFrom, emailLoginEnabled } from '../lib/auth-config.mjs';

const host = 'lcj.example.test', origin = `https://${host}`;
const env = { NODE_ENV: 'production', VERCEL_ENV: 'production', APP_ORIGIN: origin,
  HIRING_APPLICATIONS_ENABLED: 'true', HIRING_REVIEW_ENABLED: 'true', HIRING_CONTACT_EMAIL: 'hiring@example.test',
  HIRING_SUPABASE_URL: 'https://db.example.test', HIRING_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
  HIRING_SUPABASE_SERVICE_ROLE_KEY: 'fixture-service', TURNSTILE_SECRET_KEY: 'fixture-secret', NEXT_PUBLIC_TURNSTILE_SITE_KEY: 'fixture-site' };
const input = { kind: 'application', formLanguage: 'es', requestId: '11111111-1111-4111-8111-111111111111', token: 'synthetic',
  data: { firstName: 'Sample', phone: '2255550100', area: 'Example', shifts: ['days'], transportation: 'yes', languages: ['es'], smsConsent: false } };
function request(data = input, overrides = {}) {
  return new Request(`${origin}/api/hiring/apply`, { method: 'POST', headers: { host, origin, 'content-type': 'application/json', ...overrides }, body: typeof data === 'string' ? data : JSON.stringify(data) });
}

test('production hiring is opt-in, canonical, and independent of all demo switches', () => {
  const config = hiringIntakeConfig(env,host);
  assert.equal(config.hostname,host);
  assert.equal(hiringIntakeConfig({ ...env, INTAKE_ENABLED:'false' },host).siteKey,env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  for (const change of [{NODE_ENV:'development'}, {VERCEL_ENV:'preview'}, {APP_ORIGIN:origin+'/'}, {APP_ORIGIN:origin+'/x'}, {APP_ORIGIN:`http://${host}`},
    {HIRING_APPLICATIONS_ENABLED:'false'}, {HIRING_REVIEW_ENABLED:'false'}, {HIRING_CONTACT_EMAIL:'not an address'},
    {TURNSTILE_SECRET_KEY:'1x0000000000000000000000000000000AA'}, {NEXT_PUBLIC_TURNSTILE_SITE_KEY:'1x00000000000000000000AA'}]) {
    assert.equal(hiringIntakeConfig({...env,...change},host),null);
  }
  for (const key of Object.keys(env).filter(k => k !== 'VERCEL_ENV')) assert.equal(hiringIntakeConfig({...env,[key]:''},host),null,key);
  assert.equal(hiringIntakeConfig(env,'preview.example.test'),null);
  const legacyKey = role => ['header',Buffer.from(JSON.stringify({role})).toString('base64url'),'signature'].join('.');
  assert.ok(hiringReviewConfig({...env,HIRING_SUPABASE_PUBLISHABLE_KEY:legacyKey('anon')},host));
  for (const key of ['sb_secret_fixture',legacyKey('service_role')]) assert.equal(hiringReviewConfig({...env,HIRING_SUPABASE_PUBLISHABLE_KEY:key},host),null);
  assert.ok(hiringReviewConfig({...env, HIRING_APPLICATIONS_ENABLED:'false', HIRING_SUPABASE_SERVICE_ROLE_KEY: ''},host));
  assert.equal(emailLoginEnabled(env),false);
  assert.equal(intakeConfigFrom(env),null);
});

test('the review-only Arena form requires local development and no intake credentials', () => {
  const local = { NODE_ENV:'development', LCJ_ARENA_PREVIEW:'1' };
  assert.equal(arenaPreviewEnabled(local), true);
  for (const change of [{NODE_ENV:'production'}, {VERCEL_ENV:'preview'}, {VERCEL_ENV:'production'}, {LCJ_ARENA_PREVIEW:''},
    {HIRING_SUPABASE_URL:'configured'}, {HIRING_SUPABASE_SERVICE_ROLE_KEY:'configured'}, {SUPABASE_SERVICE_ROLE_KEY:'configured'},
    {NEXT_PUBLIC_SUPABASE_URL:'configured'}, {TURNSTILE_SECRET_KEY:'configured'}])
    assert.equal(arenaPreviewEnabled({...local,...change}), false);
});

test('private review, readiness and writes use only the explicit hiring project; no operations-key fallback', () => {
  const ops = { NEXT_PUBLIC_SUPABASE_URL: 'https://operations.example.test',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_operations', SUPABASE_SERVICE_ROLE_KEY: 'operations-service' };
  const both = { ...env, ...ops };
  const review = hiringReviewConfig(both, host), intake = hiringIntakeConfig(both, host);
  assert.deepEqual(review, { origin, hostname: host, url: env.HIRING_SUPABASE_URL, key: env.HIRING_SUPABASE_PUBLISHABLE_KEY });
  assert.equal(intake.url, review.url);
  assert.equal(intake.serviceKey, env.HIRING_SUPABASE_SERVICE_ROLE_KEY);
  assert.equal(hiringReviewConfig({ ...both, HIRING_SUPABASE_URL: '' }, host), null);
  assert.equal(hiringReviewConfig({ ...both, HIRING_SUPABASE_PUBLISHABLE_KEY: '' }, host), null);
  assert.ok(hiringReviewConfig({ ...both, HIRING_SUPABASE_SERVICE_ROLE_KEY: '' }, host)); // enrollment before opening
  assert.equal(hiringIntakeConfig({ ...both, HIRING_SUPABASE_SERVICE_ROLE_KEY: '' }, host), null);
  assert.equal(hiringIntakeConfig({ ...both, HIRING_SUPABASE_SERVICE_ROLE_KEY: ops.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY }, host), null);
  assert.equal(privateHiringSelected(ops), false);
  for (const k of ['HIRING_SUPABASE_URL', 'HIRING_SUPABASE_PUBLISHABLE_KEY', 'HIRING_SUPABASE_SERVICE_ROLE_KEY'])
    assert.equal(privateHiringSelected({ ...ops, [k]: env[k], HIRING_REVIEW_ENABLED: 'false', HIRING_APPLICATIONS_ENABLED: 'false' }), true);
});

test('only a same-origin, validated, verified crew application reaches the hiring RPC', async () => {
  const calls = [], verification = [];
  let challenge = {success:true, hostname:host, action:'application'}, outcome = {data:'inserted'};
  const handler = createHiringHandler({getConfig: h => hiringIntakeConfig(env,h),
    fetcher: async (_url,opts) => { verification.push(JSON.parse(opts.body)); return Response.json(challenge); },
    createAdmin: () => ({rpc:async (name,args) => { calls.push({name,args}); return outcome; }}) });
  const quote = { ...input, kind:'quote', data:{ buildingType:'office', size:'Unsure', frequency:'weekly', name:'Sample', phone:'2255550100', email:'sample@example.test' } };
  for (const [req,status] of [[request(input,{host:'preview.example.test','x-forwarded-host':host}),503],[request(input,{origin:'https://other.test'}),403],
    [request(input,{'content-type':'text/plain'}),403],[request('x'.repeat(16385)),413],[request(quote),400],
    [request({...input,organization_id:'untrusted'}),400], ...[{smsConsent:true},{referrer:'Someone'},{referralCode:'a'.repeat(64)}].map(d=>[request({...input,data:{...input.data,...d}}),400])]) {
    assert.equal((await handler(req)).status,status);
  }
  assert.deepEqual(verification,[]);
  for (const bad of [{success:true,action:'quote',hostname:host},{success:true,action:'application',hostname:'other.test'},{success:'true',action:'application',hostname:host}]) {
    challenge=bad; assert.equal((await handler(request())).status,400);
  }
  assert.equal(calls.length,0);
  challenge={success:true,action:'application',hostname:host};
  for (const [result,status] of [['inserted',200],['duplicate',200],['limited',429],['conflict',409],['closed',503],['invalid',503],[null,503]]) {
    outcome={data:result}; const response=await handler(request()); assert.equal(response.status,status);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.doesNotMatch(await response.text(),/2255550100|fixture-secret/);
  }
  outcome={data:'inserted',error:{message:'private database diagnostics'}};
  const unavailable=await handler(request());assert.equal(unavailable.status,503);assert.doesNotMatch(await unavailable.text(),/private database/);
  assert.equal(calls[0].name,'submit_hiring_application'); assert.equal(calls[0].args.p_language,'es');
  assert.equal(calls[0].args.p_origin,origin); assert.equal(calls[0].args.p_application.experienceLevel,null);
  for (const key of ['smsConsent','referrer','referralCode','token','organization_id']) assert.equal(key in calls[0].args.p_application,false);
  assert.deepEqual(verification.at(-1),{secret:env.TURNSTILE_SECRET_KEY,response:input.token});
});
