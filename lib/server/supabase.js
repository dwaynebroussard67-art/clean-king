import 'server-only';
import { privateHiringSelected } from '../hiring-config.mjs';
import { ownerOrganizations, selectedOrganization } from './organization.mjs';
import { validWindow } from './session-window.mjs';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { emailLoginEnabled, intakeConfigFrom, supabaseConfigFrom } from '../auth-config.mjs';

export function publicConfig() {
  return supabaseConfigFrom(process.env);
}
export async function sessionClient({ bootstrap = false, cookieAdapter = null } = {}) {
  const config = publicConfig();
  if (!config) return null;
  const store = cookieAdapter || (await cookies());
  const client = createServerClient(config.url, config.key, {
    cookieOptions: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' },
    cookies: cookieAdapter || {
      getAll: () => store.getAll(),
      setAll: (items) => {
        try {
          items.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          /* Refreshed by middleware for server component requests. */
        }
      },
    },
  });
  if (!bootstrap) {
    const stamp = store.get('lcj_session')?.value;
    if (!stamp) return null;
    const { data, error } = await client.auth.getClaims();
    if (error || !validWindow(stamp, data?.claims, process.env.SUPABASE_SERVICE_ROLE_KEY)) return null;
  }
  return client;
}
export function adminClient() {
  const config = publicConfig();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!config || !key || process.env.VERCEL_ENV === 'preview') return null;
  return createClient(config.url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
export function intakeConfig() {
  return intakeConfigFrom(process.env);
}
export function ownerLoginEnabled() {
  return emailLoginEnabled(process.env);
}

// The experimental referral flow is intentionally still development-only.
export function referralsEnabled() {
  return (
    process.env.NODE_ENV !== 'production' && !privateHiringSelected(process.env) &&
    process.env.REFERRALS_ENABLED === 'true' &&
    !!intakeConfig() &&
    ownerLoginEnabled()
  );
}

// Multi-franchise helpers ---------------------------------------------------

/** Look up the organization for a public intake request by its origin.
 *  Each franchise configures its own APP_ORIGIN; the organizations table
 *  stores that origin so the public form can be scoped without auth. */
export async function organizationByOrigin(origin) {
  const admin = adminClient();
  if (!admin || !origin) return null;
  const { data, error } = await admin.rpc('intake_org', { p_origin: origin });
  return !error && data ? { id: data } : null;
}

/** Select only an active authorized owner membership; an invalid explicit selection never falls back. */
export async function currentOrganization(client, requested = null, verifiedUser = null) {
  if (!client) return null;
  const user = verifiedUser || (await client.auth.getUser()).data?.user;
  if (!user) return null;
  return selectedOrganization(await ownerOrganizations(client, user), requested);
}

/** For authenticated employees, resolve their organization from employee_memberships.
 *  Employees have no owner_memberships row, so owner lookups fail for them by design.
 *  The session can read only the caller's own membership rows (RLS). */
export async function employeeOrganization(client) {
  if (!client) return null;
  const {
    data: { user },
    error,
  } = await client.auth.getUser();
  if (error || !user) return null;
  const { data, error: mError } = await client
    .from('employee_memberships')
    .select('organization_id')
    .eq('user_id', user.id)
    .eq('active', true)
    .maybeSingle();
  if (mError || !data) return null;
  return data.organization_id;
}
