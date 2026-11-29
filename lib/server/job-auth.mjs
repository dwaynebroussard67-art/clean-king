import { timingSafeEqual } from 'node:crypto';
export function jobAuthorized(req, secret) {
  if (!secret || secret.length < 32) return false;
  const a = Buffer.from(req.headers.get('authorization') || ''),
    b = Buffer.from('Bearer ' + secret);
  return a.length === b.length && timingSafeEqual(a, b);
}
