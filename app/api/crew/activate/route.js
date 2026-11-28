import { ownerLoginEnabled, sessionClient, adminClient } from '../../../../lib/server/supabase';
import { openWindow } from '../../../../lib/server/access';
import { json, error, sameOrigin, readBody } from '../../../../lib/server/http.mjs';
import { allowedHit, requestIP, tooMany } from '../../../../lib/server/rate-limit.mjs';
export async function POST(req) {
  if (!ownerLoginEnabled() || !sameOrigin(req)) return error('disabled', 403);
  if (!(await allowedHit(adminClient(), 'invite', [requestIP(req.headers)], 8, 600))) return tooMany(600);
  try {
    const { token } = await readBody(req);
    if (typeof token !== 'string' || token.length > 256) return error('invalid', 400);
    const c = await sessionClient({ bootstrap: true });
    const { error: e } = await c.auth.verifyOtp({ type: 'invite', token_hash: token });
    if (e || !(await openWindow(c))) return error('invalid', 400);
    return json({ ok: true });
  } catch {
    return error('invalid', 400);
  }
}
