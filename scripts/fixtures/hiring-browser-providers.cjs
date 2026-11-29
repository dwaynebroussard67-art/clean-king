// Loaded ONLY by the dedicated loopback Playwright server. No live provider traffic.
const { org, owner, assurance, user } = require('./bubbles-browser-identity.cjs');
const { createHash } = require('node:crypto');
let connection = null,
  version = 0;
const model = 'claude-haiku-4-5-20251001';
const nativeFetch = globalThis.fetch;
globalThis.fetch = async function fixtureFetch(input, init) {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return nativeFetch(request);
  if (url.origin === 'https://lcj-browser-fixture.supabase.co') {
    const payload = await request.json();
    if (request.headers.get('apikey') !== 'fixture-hiring-service')
      return Response.json(null, { status: 403 });
    if (payload.p_origin !== 'https://127.0.0.1:3102') return Response.json(null, { status: 403 });
    if (url.pathname === '/rest/v1/rpc/hiring_referrals_open') return Response.json(true);
    if (
      url.pathname === '/rest/v1/rpc/submit_referred_hiring_application' &&
      payload.p_code_hash === createHash('sha256').update('c'.repeat(64)).digest('hex')
    )
      return Response.json('inserted');
    if (url.pathname === '/rest/v1/rpc/hiring_is_open') return Response.json(true);
    if (
      url.pathname === '/rest/v1/rpc/submit_hiring_application' &&
      payload.p_application?.firstName === 'Ejemplo' &&
      payload.p_language === 'es'
    )
      return Response.json('inserted');
  }
  if (url.origin === 'https://separate-ops-fixture.supabase.co') {
    const aal = assurance(request.headers.get('Authorization')),
      name = url.pathname.split('/').pop();
    if (url.pathname === '/auth/v1/user') return Response.json(aal ? user : {}, { status: aal ? 200 : 401 });
    if (name === 'bubbles_owner_access')
      return Response.json(aal === 'aal2' ? { step: 'ready', org } : { step: 'denied' });
    if (request.headers.get('apikey') !== 'fixture-ops-service') return Response.json(null, { status: 403 });
    const p = await request.json();
    if (p.p_origin !== 'https://127.0.0.1:3102') return Response.json(null, { status: 403 });
    if (name === 'bubbles_admin_settings' && p.p_actor === owner)
      return Response.json(
        connection
          ? { version, keyVersion: 1, ...connection.options, lastFour: connection.lastFour }
          : { version: 0 },
      );
    if (name === 'bubbles_update_settings' && p.p_actor === owner) {
      if (p.p_version !== (connection ? version : 0)) return Response.json('conflict');
      if (p.p_remove) {
        connection = null;
        return Response.json('removed');
      }
      version++;
      connection = {
        options: p.p_options,
        sealed: p.p_sealed || connection?.sealed,
        lastFour: p.p_last_four || connection?.lastFour,
      };
      return Response.json('saved');
    }
    if (name === 'bubbles_public_enabled') return Response.json(connection?.options?.publicOn === true);
    if (name === 'bubbles_reserve') {
      if (
        !connection ||
        !(p.p_audience === 'owner'
          ? p.p_actor === owner && connection.options.ownerOn
          : p.p_audience === 'public' && p.p_actor === null && connection.options.publicOn)
      )
        return Response.json({ state: 'offline' });
      const o = connection.options;
      return Response.json({
        state: 'ok',
        org,
        provider: o.provider,
        model: o.model,
        sealed: connection.sealed,
        keyVersion: 1,
        tone: o.tone,
        notes: p.p_audience === 'owner' ? o.ownerNotes : o.publicNotes,
      });
    }
  }
  if (url.origin === 'https://api.anthropic.com') {
    if (url.pathname === '/v1/models/' + model) return Response.json({ id: model });
    const b = await request.json();
    if (url.pathname === '/v1/messages' && b.model === model)
      return Response.json({
        content: [{ type: 'text', text: `Fixture model reply (${b.messages.length} messages).` }],
      });
  }
  if (url.href === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
    const payload = await request.json();
    return Response.json({
      success: payload.response === 'browser-fixture' && payload.secret === 'fixture-turnstile-secret',
      hostname: '127.0.0.1',
      action: 'application',
    });
  }
  throw Error('External request blocked by hiring browser fixture');
};
