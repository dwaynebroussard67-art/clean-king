import { previewEnabled } from './lib/preview-gate.mjs';
import { sessionClient } from './lib/server/supabase';
import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { validWindow, pack, seconds, options, LIFETIME } from './lib/server/session-window.mjs';
export async function proxy(request) {
  let response = NextResponse.next({ request });
  const path = request.nextUrl.pathname,
    key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (
    (path.startsWith('/pitch/') || path.startsWith('/meta-ai/') || path === '/INVESTOR_PITCH.md') &&
    !previewEnabled(process.env, 'DEMO_WORKSPACE_ENABLED')
  )
    return new NextResponse(null, { status: 404 });
  if (path.startsWith('/s/')) {
    const token = path.slice(3);
    response = NextResponse.redirect(new URL('/crew/scan', process.env.APP_ORIGIN || request.url));
    if (key && /^[\w-]{43}$/.test(token))
      response.cookies.set(
        'lcj_scan',
        pack('scan', { hash: createHash('sha256').update(token).digest('hex'), exp: seconds() + 900 }, key),
        options(900),
      );
    else response.cookies.delete('lcj_scan');
    response.headers.set('Referrer-Policy', 'no-referrer');
  } else if (
    request.cookies.get('lcj_session') &&
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  ) {
    const client = await sessionClient({
      bootstrap: true,
      cookieAdapter: {
        getAll: () => request.cookies.getAll(),
        setAll(items) {
          for (const i of items) request.cookies.set(i.name, i.value);
          response = NextResponse.next({ request });
          for (const i of items) response.cookies.set(i.name, i.value, i.options);
        },
      },
    });
    const { data } = client ? await client.auth.getClaims() : {};
    const v = validWindow(request.cookies.get('lcj_session')?.value, data?.claims, key);
    if (v && !request.headers.has('next-router-prefetch') && request.headers.get('purpose') !== 'prefetch')
      response.cookies.set('lcj_session', pack('session', { ...v, seen: seconds() }, key), options(LIFETIME));
    if (!v) response.cookies.delete('lcj_session');
  }
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
export const config = {
  matcher: [
    '/owner/:path*',
    '/crew/:path*',
    '/api/owner/:path*',
    '/api/crew/:path*',
    '/onboarding/:path*',
    '/api/onboarding/:path*',
    '/s/:path*',
    '/pitch/:path*',
    '/meta-ai/:path*',
    '/INVESTOR_PITCH.md',
  ],
};
