import { browserKey } from './hiring-config.mjs';
export function originFrom(env) {
  if (env.VERCEL_ENV === 'preview') return null;
  try {
    const url = new URL(env.APP_ORIGIN);
    return url.origin === env.APP_ORIGIN &&
      (url.protocol === 'https:' ||
        (env.NODE_ENV !== 'production' && url.protocol === 'http:' && url.hostname === 'localhost'))
      ? url
      : null;
  } catch {
    return null;
  }
}
// A mis-set public key must never silently turn an authenticated session into a service role.
export function supabaseConfigFrom(env) {
  if (env.VERCEL_ENV === 'preview') return null;
  try {
    const u = new URL(env.NEXT_PUBLIC_SUPABASE_URL),
      key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (
      (u.protocol !== 'https:' &&
        !(
          env.NODE_ENV !== 'production' &&
          u.protocol === 'http:' &&
          ['localhost', '127.0.0.1'].includes(u.hostname)
        )) ||
      u.origin !== env.NEXT_PUBLIC_SUPABASE_URL ||
      !browserKey(key) ||
      key === env.SUPABASE_SERVICE_ROLE_KEY
    )
      return null;
    return { url: u.origin, key };
  } catch {
    return null;
  }
}
export function emailLoginEnabled(env) {
  return !!(
    env.OWNER_EMAIL_LINK_ENABLED === 'true' &&
    env.SUPABASE_SERVICE_ROLE_KEY &&
    supabaseConfigFrom(env) &&
    originFrom(env)
  );
}
export function intakeConfigFrom(env) {
  const url = originFrom(env);
  if (
    !url ||
    env.INTAKE_ENABLED !== 'true' ||
    !supabaseConfigFrom(env) ||
    !env.SUPABASE_SERVICE_ROLE_KEY ||
    !env.TURNSTILE_SECRET_KEY ||
    !env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
  )
    return null;
  if (
    env.NODE_ENV === 'production' &&
    [env.TURNSTILE_SECRET_KEY, env.NEXT_PUBLIC_TURNSTILE_SITE_KEY].some((x) =>
      /^[1-5]x0{10,}/i.test(x.trim()),
    )
  )
    return null;
  return {
    origin: url.origin,
    hostname: url.hostname,
    secret: env.TURNSTILE_SECRET_KEY,
    siteKey: env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
  };
}
