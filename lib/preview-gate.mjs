// A production domain can never opt into the public sample workspace. A deliberately
// enabled, access-protected Vercel Preview may show it using no production credentials.
export const previewEnabled = (env, flag) =>
  env.NODE_ENV !== 'production' || (env.VERCEL_ENV === 'preview' && env[flag] === 'true');
