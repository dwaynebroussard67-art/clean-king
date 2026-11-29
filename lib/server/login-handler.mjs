import { requestIP, tooMany } from './rate-limit.mjs';
import { error } from './http.mjs';
// Application/x-www-form-urlencoded only. No PII in redirect, log or error, including unknown accounts.
export function loginHandler({ origin, enabled, hit, client }) {
  return async (req) => {
    if (!enabled() || req.headers.get('origin') !== origin()) return error('disabled', 403);
    if (req.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded')
      return error('invalid', 400);
    let f;
    try {
      const r = req.body?.getReader(),
        parts = [];
      let n = 0;
      for (;;) {
        const { value, done } = await r.read();
        if (done) break;
        n += value.length;
        if (n > 2048) {
          await r.cancel();
          return error('too_large', 413);
        }
        parts.push(value);
      }
      f = new URLSearchParams(Buffer.concat(parts).toString('utf8'));
    } catch {
      return error('invalid', 400);
    }
    const email = (f.get('email') || '').trim().toLowerCase(),
      path = f.get('crew') === 'yes' ? '/crew/login' : '/owner/login';
    let state = 'invalid';
    if (email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      try {
        if (
          !(await hit('login-ip', [requestIP(req.headers)], 12, 600)) ||
          !(await hit('login-email', [email], 4, 600))
        )
          return tooMany(600);
      } catch {
        return tooMany(600);
      }
      try {
        const c = await client();
        await c.auth.signInWithOtp({
          email,
          options: { shouldCreateUser: false, emailRedirectTo: origin() + '/owner/auth/callback' },
        });
      } catch {
        /* uniform eligibility response */
      }
      state = 'sent';
    }
    return new Response(null, {
      status: 303,
      headers: { Location: path + '?state=' + state, 'Cache-Control': 'no-store' },
    });
  };
}
