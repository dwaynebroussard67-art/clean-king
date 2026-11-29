// Isolated Playwright provider, loaded only in the loopback dev server. No app test routes or sign-in bypass.
const { createHash, createHmac } = require('node:crypto');
const nativeFetch = globalThis.fetch,
  origin = 'https://ops-fixture.supabase.co',
  org = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  worker = '33333333-3333-4333-8333-333333333333',
  owner = '11111111-1111-4111-8111-111111111111';
const b64 = (x) => Buffer.from(JSON.stringify(x)).toString('base64url'),
  sig = (v) => createHmac('sha256', 'offline-provider-fixture').update(v).digest('base64url');
const json = (v, status = 200) => Response.json(v, { status });
function issue(id) {
  const now = Math.floor(Date.now() / 1000),
    body =
      b64({ alg: 'HS256', typ: 'JWT' }) +
      '.' +
      b64({
        sub: id,
        role: 'authenticated',
        aal: 'aal1',
        iat: now,
        exp: now + 3600,
        session_id: require('node:crypto').randomUUID(),
        amr: [{ method: 'otp', timestamp: now }],
      });
  return {
    access_token: body + '.' + sig(body),
    refresh_token: 'offline',
    token_type: 'bearer',
    expires_in: 3600,
    user: { id, last_sign_in_at: new Date().toISOString() },
  };
}
function user(req) {
  try {
    const [h, p, s] = req.headers.get('authorization').slice(7).split('.');
    if (sig(h + '.' + p) !== s) return null;
    const c = JSON.parse(Buffer.from(p, 'base64url'));
    return { id: c.sub, last_sign_in_at: new Date(c.iat * 1000).toISOString() };
  } catch {
    return null;
  }
}
globalThis.fetch = async (input, init) => {
  const url = new URL(input.url || input);
  if (url.origin !== origin) {
    if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return nativeFetch(input, init);
    throw Error('External provider not available in browser fixture');
  }
  const req = new Request(input, init),
    path = url.pathname,
    b = req.method === 'POST' ? await req.json() : {},
    u = user(req);
  if (path === '/auth/v1/otp') return b.create_user === false && b.code_challenge ? json({}) : json({}, 400);
  if (
    path === '/auth/v1/token' &&
    url.searchParams.get('grant_type') === 'pkce' &&
    b.code_verifier &&
    ['fixture-worker', 'fixture-owner'].includes(b.auth_code)
  )
    return json(issue(b.auth_code === 'fixture-worker' ? worker : owner));
  if (path === '/auth/v1/user') return u ? json(u) : json({}, 401);
  if (u?.id === worker && path === '/rest/v1/rpc/employee_referral_totals') return json([{ created:0, submitted:0 }]);
  if (u?.id === worker && path === '/rest/v1/rpc/my_referral_invitations') return json([]);
  if (path === '/rest/v1/rpc/create_employee_invitation' && req.headers.get('apikey') === 'synthetic-service-key' &&
    b.p_organization_id === org && b.p_employee_id === worker && /^[a-f0-9]{64}$/.test(b.p_hash))
    return json(new Date(Date.now() + 7*86400_000).toISOString());
  if (path === '/rest/v1/rpc/rate_limit_hit') return json(true);
  if (path === '/rest/v1/owner_memberships' && u)
    return json(
      u.id !== owner
        ? []
        : url.searchParams.get('select')?.includes('organizations')
          ? [{ organizations: { id: org, slug: 'example', status: 'active', name: 'Example' } }]
          : [{ user_id: owner }],
    );
  if (path === '/rest/v1/employee_memberships' && u)
    return json(u.id === worker ? [{ organization_id: org, active: true }] : []);
  if (
    path === '/rest/v1/rpc/record_scan' &&
    b.p_user === worker &&
    b.p_org === org &&
    b.p_token_hash === createHash('sha256').update('x'.repeat(43)).digest('hex')
  )
    return json([{ result: 'accepted', area_label: 'East classroom', flags: [] }]);
  if (path === '/rest/v1/rpc/scan_roster' && b.p_actor === owner && b.p_org === org)
    return json([{ user_id: worker, display_name: 'Example worker' }]);
  if (path === '/rest/v1/sensitive_items' && u?.id === owner)
    return json([
      {
        id: '11111111-2222-4333-8444-555555555555',
        field_key: 'employee_license',
        subject_key: 'employee:' + worker,
        mask: '••••0123',
      },
    ]);
  if (u?.id === owner && path.startsWith('/rest/v1/')) return json([]);
  return json({}, 403);
};
