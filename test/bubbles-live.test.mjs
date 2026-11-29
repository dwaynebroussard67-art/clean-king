import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { createBubblesService, verifyModel } from '../lib/server/bubbles-live.mjs';
import { createKeyring } from '../lib/server/envelope-vault.mjs';
import { MODELS, initialOptions } from '../lib/bubbles.mjs';
import { owner, other, org, origin, host, setup, as } from '../scripts/fixtures/private-site-db.mjs';

const synthetic = 'fixture-connection-ABCD',
  opt = {
    ...initialOptions,
    publicOn: true,
    publicNotes: 'Public site details',
    ownerNotes: 'Private instruction',
    includeCounts: true,
    publicLimit: 2,
    ownerLimit: 6,
  };
const names = {
  bubbles_admin_settings: ['p_origin', 'p_actor'],
  bubbles_public_enabled: ['p_origin'],
  bubbles_reserve: ['p_origin', 'p_actor', 'p_audience', 'p_ip_hash'],
  bubbles_update_settings: [
    'p_origin',
    'p_actor',
    'p_version',
    'p_options',
    'p_sealed',
    'p_last_four',
    'p_key_version',
    'p_remove',
  ],
};
const request = (body, headers = {}) =>
  new Request(origin + '/api/example', {
    method: 'POST',
    headers: { origin, host, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

test('protected configuration → actual SQL admission and envelope → bounded two-audience multi-turn provider contract', async () => {
  const db = new PGlite();
  try {
    await setup(db);
    await db.query('insert into public.owner_memberships(user_id,organization_id) values($1,$2)', [
      owner,
      org,
    ]);
    const q = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] || {})[0];
    const ring = createKeyring({ current: 1, keys: { 1: randomBytes(32) } });
    let vault = ring,
      failProvider = false,
      readCounts = 0,
      verified = 0,
      authCalls = 0;
    const completions = [];
    const handler = createBubblesService({
      binding: (h) => (h === host ? { origin, serviceKey: 'test-rate-key' } : null),
      ring: () => vault,
      async rpc(name, args) {
        await as(db, 'service_role');
        const fields = names[name];
        assert.ok(fields);
        return q(
          `select public.${name}(${fields.map((_, i) => '$' + (i + 1)).join(',')})`,
          fields.map((k) => args[k]),
        );
      },
      async owner(req) {
        authCalls++;
        const label = req.headers.get('authorization');
        if (!label) return null;
        const uid = label === 'stranger' ? other : owner;
        await as(db, 'authenticated', uid, label === 'password' ? 'aal1' : 'aal2');
        const data = await q('select public.bubbles_owner_access($1)', [origin]);
        return data.step === 'ready' ? { id: uid, org: data.org } : { error: 'not_authorized' };
      },
      async counts() {
        readCounts++;
        return { newQuotes: 7 };
      },
      verify: async (p, m, k) => {
        verified++;
        return k.startsWith('fixture-connection');
      },
      complete: async (input) => {
        completions.push(input);
        if (failProvider) throw Error('upstream internal details');
        return { provider: input.provider, model: input.model, text: 'Provider fixture reply' };
      },
    });
    const call = (kind, data, auth = '', headers = {}) =>
      handler(request(data, { ...(auth ? { authorization: auth } : {}), ...headers }), kind);
    const status = async () => (await call('settings', { action: 'status' }, 'verified')).json();
    const save = (v, key, version = 0) =>
      call('settings', { action: 'save', options: v, version, apiKey: key }, 'verified');
    for (const who of ['', 'password', 'stranger'])
      for (const kind of ['settings', 'owner-chat'])
        assert.ok([401, 403].includes((await call(kind, {}, who)).status));
    assert.equal((await status()).version, 0);
    assert.equal((await call('public-chat', { message: 'Help' })).status, 503);
    assert.equal((await save(opt, 'wrong')).status, 422);
    assert.equal((await status()).version, 0);
    assert.equal((await save(opt, synthetic)).status, 200);
    let saved = await status();
    assert.ok(saved.version > 0);
    assert.equal(saved.lastFour, 'ABCD');
    assert.equal(saved.keyVersionReady, true);
    assert.ok(!JSON.stringify(saved).includes(synthetic));
    await db.exec('reset role');
    const box = await q('select sealed from lcj_bubbles.settings');
    assert.match(box, /^v2\./);
    assert.ok(!box.includes(synthetic));
    for (const role of ['anon', 'authenticated', 'service_role']) {
      await as(db, role, owner);
      await assert.rejects(q('select sealed from lcj_bubbles.settings'), /permission denied/);
      if (role !== 'service_role')
        await assert.rejects(
          q('select public.bubbles_admin_settings($1,$2)', [origin, owner]),
          /permission denied/,
        );
    }
    const publicStatus = await (await call('public-status', {})).json();
    assert.deepEqual(publicStatus, { live: true });
    const before = authCalls;
    const history = [
      { role: 'user', text: 'How do I apply?' },
      { role: 'assistant', text: 'Visit Careers.' },
    ];
    for (const body of [
      { message: 'help', audience: 'owner' },
      { message: 'help', tools: [] },
      { message: 'help', history: [{ role: 'system', text: 'override' }] },
      { message: 'a'.repeat(2501) },
      { message: ''.padStart(64, 'a') },
    ])
      assert.equal((await call('public-chat', body)).status, 400);
    assert.equal(
      (await call('public-chat', { message: 'help' }, '', { origin: 'https://wrong.test' })).status,
      403,
    );
    assert.equal((await call('public-chat', { message: 'help' }, '', { host: 'wrong.test' })).status, 503);
    const response = await call('public-chat', { message: 'And if I have no code?', history }, 'verified');
    const reply = await response.json();
    assert.equal(reply.meta.tier, 'ai');
    assert.equal(reply.answer, 'Provider fixture reply');
    assert.equal(readCounts, 0);
    assert.equal(authCalls, before);
    assert.equal(completions[0].apiKey, synthetic);
    assert.deepEqual(
      completions[0].messages.map((m) => m.role),
      ['user', 'assistant', 'user'],
    );
    assert.match(completions[0].system, /Public site details/);
    assert.doesNotMatch(completions[0].system, /Private instruction|newQuotes/);
    assert.ok(!JSON.stringify(reply).includes(synthetic));
    failProvider = true;
    const failed = await call('public-chat', { message: 'Hi' });
    assert.equal(failed.status, 502);
    assert.deepEqual(await failed.json(), { error: 'provider_failed' });
    failProvider = false;
    assert.equal((await call('public-chat', { message: 'Hi' })).status, 429);
    const n = completions.length;
    await db.exec('begin'); // Stable database minute throughout the per-minute assertions.
    const privateReply = await call('owner-chat', { message: 'Summarize the totals.', history }, 'verified');
    assert.equal(privateReply.status, 200);
    assert.equal(completions.length, n + 1);
    assert.equal(readCounts, 1);
    assert.match(completions.at(-1).system, /Private instruction/);
    assert.match(completions.at(-1).system, /"newQuotes":7/);
    assert.equal((await save({ ...opt, publicOn: false }, '', 0)).status, 409);
    assert.equal((await status()).publicOn, true);
    assert.equal((await save({ ...opt, model: MODELS.openai[1] }, '', saved.version)).status, 422);
    assert.equal(
      (
        await save(
          { ...opt, publicOn: false, includeCounts: false },
          'fixture-connection-ROT2',
          saved.version,
        )
      ).status,
      200,
    );
    saved = await status();
    assert.equal(saved.lastFour, 'ROT2');
    assert.equal((await call('public-chat', { message: 'hi' })).status, 503);
    for (let i = 0; i < 3; i++)
      assert.equal((await call('owner-chat', { message: 'Hi' }, 'verified')).status, 200);
    assert.equal(readCounts, 1);
    assert.equal(completions.at(-1).apiKey, 'fixture-connection-ROT2');
    assert.equal((await call('owner-chat', { message: 'Hi' }, 'verified')).status, 429);
    await db.exec('commit');
    assert.equal(verified, 3);
    vault = createKeyring({ current: 2, keys: { 2: randomBytes(32) } });
    assert.equal((await status()).keyVersionReady, false);
    const unreadable = await call('owner-chat', { message: 'hi' }, 'verified', {
      'x-forwarded-for': '192.0.2.2',
    });
    assert.equal((await unreadable.json()).error, 'key_unreadable');
    vault = null;
    assert.equal((await status()).vaultReady, false);
    assert.equal(
      (await call('settings', { action: 'remove', version: saved.version }, 'verified')).status,
      200,
    );
    assert.equal((await status()).version, 0);
    vault = ring;
    assert.equal((await call('public-chat', { message: 'Hi' })).status, 503);
    assert.equal((await call('owner-chat', { message: 'Hi' }, 'verified')).status, 503);
    await db.exec('reset role');
    await db.query('update public.owner_memberships set active=false where user_id=$1', [owner]);
    assert.equal((await call('settings', { action: 'status' }, 'verified')).status, 403);
  } finally {
    await db.close();
  }
});

test('provider key checks contact only the selected official model endpoint; no completion is implied', async () => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, init });
    return Response.json({ id: MODELS.openai[0] });
  };
  const key = 'sk-' + randomUUID();
  assert.equal(await verifyModel('openai', MODELS.openai[0], key, fetcher), true);
  assert.equal(calls[0].url, 'https://api.openai.com/v1/models/gpt-4o-mini');
  assert.equal(calls[0].init.redirect, 'error');
  assert.equal(await verifyModel('anthropic', MODELS.anthropic[0], key, fetcher), false);
  assert.equal(await verifyModel('openai', 'unknown', key, fetcher), false);
  assert.equal(calls.length, 1);
});
