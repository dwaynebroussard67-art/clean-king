import { unpack, seconds } from '../../../../lib/server/session-window.mjs';
import { openWindow } from '../../../../lib/server/access';
import { NextResponse } from 'next/server';
import { signedInDestination } from '../../../../lib/server/auth-destination.js';
import { sessionClient, ownerLoginEnabled } from '../../../../lib/server/supabase.js';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const code = new URL(request.url).searchParams.get('code');
  if (ownerLoginEnabled() && code) {
    const client = await sessionClient({ bootstrap: true });
    if (client) {
      const { error } = await client.auth.exchangeCodeForSession(code);
      if (!error) {
        const { data, error: userError } = await client.auth.getUser();
        const pending = unpack(
          'scan',
          request.cookies.get('lcj_scan')?.value,
          process.env.SUPABASE_SERVICE_ROLE_KEY,
        );
        const destination =
          userError || !data?.user?.id || !(await openWindow(client))
            ? '/not-approved'
            : await signedInDestination(client, data.user.id, pending?.exp >= seconds());
        return NextResponse.redirect(new URL(destination, process.env.APP_ORIGIN));
      }
    }
  }
  return NextResponse.redirect(new URL('/owner/login?state=invalid', request.url));
}
