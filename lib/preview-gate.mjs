// A production domain can never opt into the public sample workspace. A deliberately
// enabled, access-protected Vercel Preview may show it using no production credentials.
export const previewEnabled = (env, flag) =>
  env.NODE_ENV !== 'production' || (env.VERCEL_ENV === 'preview' && env[flag] === 'true');

// Local, credential-free Arena preview only; never relax embedding or offer a dry run on a deployment.
const intakeCredentials = [
  'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY',
  'HIRING_SUPABASE_URL', 'HIRING_SUPABASE_PUBLISHABLE_KEY', 'HIRING_SUPABASE_SERVICE_ROLE_KEY',
  'NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY',
];
export const arenaPreviewEnabled = env => env.NODE_ENV === 'development' && !env.VERCEL_ENV &&
  env.LCJ_ARENA_PREVIEW === '1' && intakeCredentials.every(key => !env[key]);
