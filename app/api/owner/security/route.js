import { ownerAccess } from '../../../../lib/server/access';
import { adminClient } from '../../../../lib/server/supabase';
import { allowedHit, tooMany } from '../../../../lib/server/rate-limit.mjs';
import { json, error, readBody, sameOrigin } from '../../../../lib/server/http.mjs';
export async function POST(req) {
  if (!sameOrigin(req)) return error('origin', 403);
  try {
    const a = await ownerAccess(req.headers.get('x-lcj-organization'));
    if (!a) return error('sign_in', 401);
    if (!(await allowedHit(adminClient(), 'mfa', [a.org, a.user.id], 15, 300))) return tooMany(300);
    const b = await readBody(req);
    const m = a.client.auth.mfa;
    if (b.action === 'enroll') {
      const all = await m.listFactors();
      if (all.error || all.data.totp.length) return error('already_enrolled', 409);
      // A cancelled enrollment can be restarted; never remove a verified factor.
      for (const f of all.data.all.filter(
        (f) => f.factor_type === 'totp' && f.status === 'unverified' && f.friendly_name === 'LCJ',
      ))
        await m.unenroll({ factorId: f.id });
      const r = await m.enroll({ factorType: 'totp', friendlyName: 'LCJ' });
      return r.error ? error('enroll_failed', 400) : json({ id: r.data.id, qr: r.data.totp.qr_code });
    }
    if (b.action === 'verify' && /^\d{6}$/.test(b.code || '') && typeof b.id === 'string') {
      const r = await m.challengeAndVerify({ factorId: b.id, code: b.code });
      return r.error ? error('verify_failed', 403) : json({ ok: true });
    }
    return error('invalid_request', 400);
  } catch {
    return error('mfa_unavailable', 503);
  }
}
