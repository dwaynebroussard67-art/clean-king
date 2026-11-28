// This is a separate production capability, never a relaxation of the demo flags.
// No preview aliases, forwarded host overrides, or shared development credentials.
export function browserKey(value) {
  if (typeof value !== 'string') return false;
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(value)) return true;
  // Legacy anon key classification only (not authentication). Never serialize a service key to the desk.
  try {
    const pieces = value.split('.');
    return (
      pieces.length === 3 && JSON.parse(Buffer.from(pieces[1], 'base64url').toString('utf8')).role === 'anon'
    );
  } catch {
    return false;
  }
}

export function hiringReviewConfig(env, host) {
  if (
    env.NODE_ENV !== 'production' ||
    env.HIRING_REVIEW_ENABLED !== 'true' ||
    (env.VERCEL_ENV && env.VERCEL_ENV !== 'production')
  )
    return null;
  try {
    const origin = new URL(env.APP_ORIGIN),
      db = new URL(env.NEXT_PUBLIC_SUPABASE_URL);
    if (
      origin.protocol !== 'https:' ||
      origin.origin !== env.APP_ORIGIN ||
      origin.host !== host ||
      db.protocol !== 'https:' ||
      db.origin !== env.NEXT_PUBLIC_SUPABASE_URL ||
      !browserKey(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ||
      env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY === env.SUPABASE_SERVICE_ROLE_KEY
    )
      return null;
    return {
      origin: origin.origin,
      hostname: origin.hostname,
      url: db.origin,
      key: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    };
  } catch {
    return null;
  }
}

export function hiringIntakeConfig(env, host) {
  const review = hiringReviewConfig(env, host);
  const secret = env.TURNSTILE_SECRET_KEY,
    siteKey = env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  // Cloudflare's published dummy credentials must never open a real form.
  const usable = (value) =>
    typeof value === 'string' &&
    value.length > 0 &&
    value === value.trim() &&
    !/^[1-5]x0{10,}/i.test(value.trim());
  const contact = env.HIRING_CONTACT_EMAIL;
  if (!contact || contact.length > 254 || !/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(contact))
    return null;
  if (
    !review ||
    env.HIRING_APPLICATIONS_ENABLED !== 'true' ||
    !env.SUPABASE_SERVICE_ROLE_KEY ||
    !usable(secret) ||
    !usable(siteKey)
  )
    return null;
  return { origin: review.origin, hostname: review.hostname, secret, siteKey, contact };
}

// Partial or paused private hiring must never fall back to the shared outbox.
export const privateHiringSelected=env=>env.HIRING_REVIEW_ENABLED==='true'||env.HIRING_APPLICATIONS_ENABLED==='true';
