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

// Explicit binding: a missing hiring credential must never select the operations project.
// Only url/key from this config may be passed to the reviewer's browser.
export function hiringReviewConfig(env, host) {
  if (
    env.NODE_ENV !== 'production' ||
    env.HIRING_REVIEW_ENABLED !== 'true' ||
    (env.VERCEL_ENV && env.VERCEL_ENV !== 'production')
  ) return null;
  try {
    const origin = new URL(env.APP_ORIGIN);
    const db = new URL(env.HIRING_SUPABASE_URL);
    const key = env.HIRING_SUPABASE_PUBLISHABLE_KEY;
    if (
      origin.protocol !== 'https:' || origin.origin !== env.APP_ORIGIN || origin.host !== host ||
      db.protocol !== 'https:' || db.origin !== env.HIRING_SUPABASE_URL ||
      !browserKey(key) || key === env.HIRING_SUPABASE_SERVICE_ROLE_KEY || key === env.SUPABASE_SERVICE_ROLE_KEY
    ) return null;
    return { origin: origin.origin, hostname: origin.hostname, url: db.origin, key };
  } catch {
    return null;
  }
}

// Server only. The intake page passes the public site key and contact to its form, not this object.
export function hiringIntakeConfig(env, host) {
  const review = hiringReviewConfig(env, host);
  const secret = env.TURNSTILE_SECRET_KEY, siteKey = env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  // Cloudflare's published dummy credentials must never open a real form.
  const usable = (value) => typeof value === 'string' && value.length > 0 &&
    value === value.trim() && !/^[1-5]x0{10,}/i.test(value);
  const contact = env.HIRING_CONTACT_EMAIL, serviceKey = env.HIRING_SUPABASE_SERVICE_ROLE_KEY;
  if (!review || env.HIRING_APPLICATIONS_ENABLED !== 'true' ||
    typeof serviceKey !== 'string' || !serviceKey || serviceKey.trim() !== serviceKey || browserKey(serviceKey) ||
    !usable(secret) || !usable(siteKey) || !contact || contact.length > 254 ||
    !/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(contact)) return null;
  return { origin: review.origin, hostname: review.hostname, url: review.url, serviceKey, secret, siteKey, contact, referrals: env.HIRING_REFERRALS_ENABLED === 'true' };
}

// Keep the shared application endpoint closed even while provisioning or pausing the private desk.
export const privateHiringSelected = env => !!(
  env.HIRING_REVIEW_ENABLED === 'true' || env.HIRING_APPLICATIONS_ENABLED === 'true' || env.HIRING_REFERRALS_ENABLED === 'true' ||
  env.HIRING_SUPABASE_URL || env.HIRING_SUPABASE_PUBLISHABLE_KEY || env.HIRING_SUPABASE_SERVICE_ROLE_KEY
);
