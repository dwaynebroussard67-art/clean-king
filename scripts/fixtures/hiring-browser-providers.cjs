// Loaded ONLY by the dedicated loopback Playwright server. No live provider traffic.
const nativeFetch = globalThis.fetch;
globalThis.fetch = async function fixtureFetch(input, init) {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return nativeFetch(request);
  if (url.origin === 'https://lcj-browser-fixture.supabase.co') {
    const payload = await request.json();
    if (request.headers.get('apikey') !== 'fixture-hiring-service') return Response.json(null, {status:403});
    if (payload.p_origin !== 'https://127.0.0.1:3102') return Response.json(null, {status:403});
    if (url.pathname === '/rest/v1/rpc/hiring_is_open') return Response.json(true);
    if (url.pathname === '/rest/v1/rpc/submit_hiring_application' && payload.p_application?.firstName === 'Ejemplo' && payload.p_language === 'es') return Response.json('inserted');
  }
  if (url.href === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
    const payload = await request.json();
    return Response.json({success:payload.response === 'browser-fixture' && payload.secret === 'fixture-turnstile-secret',hostname:'127.0.0.1',action:'application'});
  }
  throw Error('External request blocked by hiring browser fixture');
};
