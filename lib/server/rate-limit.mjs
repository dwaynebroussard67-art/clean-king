import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
export function requestIP(headers) {
  const ip = headers.get('x-forwarded-for')?.split(',')[0].trim();
  return ip && isIP(ip) ? ip : 'unknown'; // shared fallback, never a bypass
}
export function rateKey(secret, origin, scope, ...parts) {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['lcj-limit-v1', origin, scope, ...parts]))
    .digest('hex');
}
export async function allowedHit(client, scope, parts, limit, seconds, env = process.env) {
  try {
    if (!client || !env.APP_ORIGIN || !env.SUPABASE_SERVICE_ROLE_KEY) return false;
    const { data, error } = await client.rpc('rate_limit_hit', {
      p_key: rateKey(env.SUPABASE_SERVICE_ROLE_KEY, env.APP_ORIGIN, scope, ...parts),
      p_limit: limit,
      p_window_seconds: seconds,
    });
    return !error && data === true;
  } catch {
    return false;
  }
}
export const tooMany = (seconds = 60) =>
  Response.json(
    { error: 'rate_limited' },
    { status: 429, headers: { 'Retry-After': String(seconds), 'Cache-Control': 'no-store' } },
  );
