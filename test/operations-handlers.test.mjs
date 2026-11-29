import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { createScanHandler } from '../lib/server/scan-handler.mjs';
import { pack, unpack, validWindow, seconds, IDLE, LIFETIME } from '../lib/server/session-window.mjs';
import { loginHandler } from '../lib/server/login-handler.mjs';
import { ownerEndpoint, employeeEndpoint } from '../lib/server/onboard-http.mjs';
import { createKeyring } from '../lib/server/envelope-vault.mjs';
import { selectedOrganization } from '../lib/server/organization.mjs';
import { csvCell } from '../lib/server/scan-board.mjs';
const origin = 'https://example.test',
  org = randomUUID(),
  user = randomUUID(),
  staff = randomUUID(),
  item = randomUUID(),
  key = randomBytes(32).toString('hex');
const digest = (x) => createHash('sha256').update(x).digest('hex');
const req = (body = {}, opts = {}) =>
  new Request(origin + (opts.path || '/api'), {
    method: opts.method || 'POST',
    headers: { origin, 'content-type': 'application/json', ...opts.headers },
    body: opts.method === 'GET' ? undefined : JSON.stringify(body),
  });
test('session cookie is purpose-, session- and identity-bound, with idle and hard expiry; explicit org cannot fall back', () => {
  const now = seconds(),
    claims = { sub: user, session_id: randomUUID() };
  const stamp = (start, seen) => pack('session', { start, seen, sub: user, sid: claims.session_id }, key);
  const c = stamp(now, now);
  assert.ok(validWindow(c, claims, key, now));
  for (const bad of [
    c + 'x',
    '',
    stamp(now - IDLE, now - IDLE),
    stamp(now - LIFETIME, now),
    stamp(now + 3, now + 3),
  ])
    assert.equal(validWindow(bad, claims, key, now), null);
  assert.equal(validWindow(c, { ...claims, session_id: randomUUID() }, key), null);
  assert.equal(validWindow(c, { ...claims, sub: staff }, key), null);
  assert.equal(unpack('scan', c, key), null);
  const all = ['b', 'a'].map((id) => ({ id, status: 'active' }));
  assert.equal(selectedOrganization(all), 'a');
  assert.equal(selectedOrganization(all, 'b'), 'b');
  assert.equal(selectedOrganization(all, 'x'), null);
  assert.equal(csvCell('\n=SUM(A1)'), `"' =SUM(A1)"`);
});
test('email login requires trusted origin, shared IP and email budgets; no signup, identity disclosure or redirect injection', async () => {
  let hits = [],
    otp = [],
    limit = false;
  const handle = loginHandler({
    origin: () => origin,
    enabled: () => true,
    hit: async (s, p) => {
      hits.push([s, p]);
      return !limit;
    },
    client: async () => ({
      auth: {
        signInWithOtp: (v) => {
          otp.push(v);
          throw Error('unknown address');
        },
      },
    }),
  });
  const request = (o = origin) =>
    new Request(origin + '/api/auth/link', {
      method: 'POST',
      headers: { origin: o, 'x-forwarded-for': '192.0.2.10, 10.0.0.1' },
      body: new URLSearchParams({ email: 'EMP@Example.test', crew: 'yes', next: 'https://other.example' }),
    });
  assert.equal((await handle(request('https://other.example'))).status, 403);
  const r = await handle(request());
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/crew/login?state=sent');
  assert.deepEqual(hits, [
    ['login-ip', ['192.0.2.10']],
    ['login-email', ['emp@example.test']],
  ]);
  assert.deepEqual(otp[0].options, {
    shouldCreateUser: false,
    emailRedirectTo: origin + '/owner/auth/callback',
  });
  limit = true;
  const denied = await handle(request());
  assert.equal(denied.status, 429);
  assert.equal(denied.headers.get('retry-after'), '600');
  assert.equal(otp.length, 1);
});
test('scan derives user and tenant from session, accepts only a signed pending scan or decoded token; no raw code passed to DB', async () => {
  let ctx = null,
    data = null,
    count = 0,
    stored = null;
  const token = randomBytes(32).toString('base64url');
  let pending = pack('scan', { hash: digest(token), exp: seconds() + 60 }, key);
  const handle = createScanHandler({
    access: async () => ctx,
    origin: () => origin,
    key: () => key,
    cookie: (n) => (n === 'lcj_scan' ? pending : stored),
    remember: (d) => {
      stored = d;
      pending = null;
    },
    admin: () => ({
      rpc: async (name, p) => {
        count++;
        assert.equal(name, 'record_scan');
        assert.equal(p.p_org, org);
        assert.equal(p.p_user, user);
        assert.equal(p.p_token_hash, digest(token));
        assert.match(p.p_device_hash, /^[0-9a-f]{64}$/);
        assert.ok(!Object.values(p).includes(token));
        return { data };
      },
    }),
  });
  assert.equal((await handle(req())).status, 401);
  ctx = { org, user: { id: user } };
  assert.equal((await handle(req({ token, p_user: staff }))).status, 400);
  assert.equal(count, 0);
  data = [{ result: 'accepted', area_label: 'East', flags: ['cart_confirmed', 'new_device'] }];
  assert.deepEqual(await (await handle(req())).json(), {
    result: 'accepted',
    area: 'East',
    cartFirst: false,
    cartConfirmed: true,
  });
  assert.match(stored, /^[0-9a-f]{32}$/);
  assert.equal((await handle(req())).status, 400);
  data = [{ result: 'rate_limited' }];
  let r = await handle(req({ token }));
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('retry-after'), '60');
  pending = pack('scan', { hash: digest(token), exp: seconds() - 1 }, key);
  assert.equal((await handle(req())).status, 400);
  assert.equal((await handle(req({ token }, { headers: { origin: 'https://other.test' } }))).status, 403);
});

test('owner/employee HTTP boundary: one-time encrypted submission → masked entry → reasoned fresh TOTP reveal → delete', async () => {
  const ring = createKeyring({ current: 1, keys: { 1: randomBytes(32) } }),
    now = Date.now();
  let aal = 'aal2',
    last = now,
    amrAt = now,
    method = 'mfa/totp',
    allow = true,
    requested = null,
    wrapped = null,
    stored = null,
    used = false,
    deletes = 0,
    reveals = 0;
  const ctx = () => ({
    org,
    client: {
      auth: {
        getClaims: async () => ({
          data: {
            claims: {
              aal,
              sub: user,
              amr: [
                { method: 'otp', timestamp: Math.floor(amrAt / 1000) },
                { method, timestamp: Math.floor(now / 1000) },
              ],
            },
          },
        }),
      },
    },
    user: {
      id: user,
      last_sign_in_at: new Date(last).toISOString(),
      factors: [{ factor_type: 'totp', status: 'verified' }],
    },
  });
  const rpc = async (name, p) => {
    switch (name) {
      case 'scan_roster':
        return [{ user_id: staff }];
      case 'issue_sensitive_request':
        requested = p;
        return 'later';
      case 'peek_sensitive_request':
        return requested?.p_token_hash === p.p_token_hash
          ? [
              {
                organization_id: org,
                subject_key: 'employee:' + staff,
                field_keys: requested.p_field_keys,
                state: used ? 'used' : 'open',
              },
            ]
          : [];
      case 'get_org_data_key':
        return wrapped ? [wrapped] : [];
      case 'ensure_org_data_key':
        wrapped = { wrapped_dek: p.p_wrapped, kek_version: 1, version: 1 };
        return [wrapped];
      case 'submit_sensitive_items':
        if (used) return 'used';
        stored = p.p_items[0];
        used = true;
        return 'ok';
      case 'vault_reveal':
        reveals++;
        assert.deepEqual([p.p_org, p.p_actor, p.p_reason], [org, user, 'employee_requested']);
        return [{ ...stored, subject_key: 'employee:' + staff }];
      case 'vault_delete':
        deletes++;
        return true;
      default:
        throw Error('private provider details');
    }
  };
  const deps = {
    keyring: () => ring,
    origin: () => origin,
    adminRpc: () => rpc,
    access: async () => ctx(),
    now: () => now,
  };
  const owner = (op, b) => ownerEndpoint(op, deps)(req(b, { method: op === 'revoke' ? 'DELETE' : 'POST' }));
  const employee = employeeEndpoint({ ...deps, allowed: async () => allow });
  assert.equal(
    (await owner('employee-link', { employeeKey: org, fieldKeys: ['employee_license'] })).status,
    400,
  );
  const issued = await owner('employee-link', { employeeKey: staff, fieldKeys: ['employee_license'] });
  assert.match(issued.headers.get('cache-control'), /no-store/);
  const { token } = await issued.json();
  assert.equal(requested.p_token_hash, digest(token));
  assert.ok(!Object.values(requested).includes(token));
  const headers = { authorization: 'Bearer ' + token };
  assert.equal(
    (await employee(req(null, { path: '/api?token=' + token, method: 'GET', headers }))).status,
    400,
  );
  const meta = await employee(req(null, { method: 'GET', headers }));
  assert.match(meta.headers.get('cache-control'), /no-store/);
  assert.deepEqual(
    (await meta.json()).fields.map((f) => f.key),
    ['employee_license'],
  );
  allow = false;
  assert.equal((await employee(req(null, { method: 'GET', headers }))).status, 429);
  allow = true;
  const values = { employee_license: 'TEST0123' };
  const post = (v) => employee(req({ values: v }, { headers }));
  assert.equal((await post({})).status, 400);
  assert.equal((await post({ ...values, business_account: '11112222' })).status, 400);
  assert.deepEqual(await (await post(values)).json(), { ok: true });
  assert.ok(stored.ciphertext.startsWith('v2.'));
  assert.ok(!JSON.stringify(stored).includes(values.employee_license));
  assert.equal((await post(values)).status, 400);
  const b = { itemId: item, reason: 'employee_requested', stepUpAt: now, aal: 'aal2' };
  aal = 'aal1';
  for (const op of ['sensitive', 'reveal', 'revoke']) assert.equal((await owner(op, b)).status, 403);
  aal = 'aal2';
  method = 'mfa/webauthn';
  assert.equal((await owner('reveal', b)).status, 403);
  method = 'mfa/totp';
  assert.equal((await owner('reveal', { ...b, reason: '' })).status, 400);
  last = now - 360000;
  assert.equal((await (await owner('reveal', b)).json()).error, 'step_up_required');
  last = now;
  amrAt = now - 360000;
  assert.equal((await owner('reveal', b)).status, 403);
  assert.equal(reveals, 0);
  amrAt = now;
  const opened = await owner('reveal', b);
  assert.match(opened.headers.get('cache-control'), /no-store/);
  assert.deepEqual(await opened.json(), { value: 'TEST0123' });
  assert.equal(reveals, 1);
  assert.deepEqual(await (await owner('revoke', b)).json(), { ok: true });
  assert.equal(deletes, 1);
  const fault = ownerEndpoint('employee-link', {
    ...deps,
    adminRpc: () => async () => {
      throw Error('private provider details');
    },
  });
  const failure = await fault(req({ employeeKey: staff, fieldKeys: ['employee_license'] }));
  assert.equal(failure.status, 503);
  assert.doesNotMatch(await failure.text(), /private provider details/);
});
