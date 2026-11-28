import { createHmac, timingSafeEqual } from 'node:crypto';
export const IDLE = 15 * 60,
  LIFETIME = 8 * 3600;
export const seconds = () => Math.floor(Date.now() / 1000);
export function pack(scope, data, key) {
  if (!key) return '';
  const body = Buffer.from(JSON.stringify(data)).toString('base64url');
  return (
    body +
    '.' +
    createHmac('sha256', key)
      .update(scope + '|' + body)
      .digest('base64url')
  );
}
export function unpack(scope, value, key) {
  try {
    if (!key || typeof value !== 'string' || value.length > 1024) return null;
    const [body, tag, ...extra] = value.split('.');
    const sig = createHmac('sha256', key)
      .update(scope + '|' + body)
      .digest();
    const got = Buffer.from(tag, 'base64url');
    if (extra.length || sig.length !== got.length || !timingSafeEqual(sig, got)) return null;
    return JSON.parse(Buffer.from(body, 'base64url').toString());
  } catch {
    return null;
  }
}
export function validWindow(cookie, claims, key, now = seconds()) {
  const v = unpack('session', cookie, key);
  return v &&
    claims?.session_id &&
    v.sid === claims.session_id &&
    v.sub === claims.sub &&
    Number.isSafeInteger(v.start) &&
    Number.isSafeInteger(v.seen) &&
    v.start <= v.seen &&
    v.seen <= now &&
    now - v.start < LIFETIME &&
    now - v.seen < IDLE
    ? v
    : null;
}
export const options = (maxAge) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
  maxAge,
});
