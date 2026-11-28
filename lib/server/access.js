import 'server-only';
import { cookies } from 'next/headers';
import { sessionClient, adminClient, currentOrganization, ownerLoginEnabled } from './supabase';
import { supabaseRpc } from './onboarding-vault-handler.mjs';
import { options, pack, seconds, LIFETIME } from './session-window.mjs';
export async function openWindow(client) {
  const { data, error } = await client.auth.getClaims();
  const c = data?.claims;
  const now = seconds();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (error || !key || !c?.session_id || !c?.sub) return false;
  (await cookies()).set(
    'lcj_session',
    pack('session', { sid: c.session_id, sub: c.sub, start: now, seen: now }, key),
    options(LIFETIME),
  );
  return true;
}
export async function ownerAccess(requested = null) {
  if (!ownerLoginEnabled()) return null;
  const client = await sessionClient();
  if (!client) return null;
  const { data, error } = await client.auth.getUser();
  if (error || !data?.user) return null;
  const org = await currentOrganization(client, requested, data.user);
  return org ? { client, user: data.user, org } : null;
}
export function adminRpc() {
  const admin = adminClient();
  return admin ? supabaseRpc(admin) : null;
}
export async function workerAccess() {
  if (!ownerLoginEnabled()) return null;
  const client = await sessionClient();
  if (!client) return null;
  const { data, error } = await client.auth.getUser();
  if (error || !data?.user) return null;
  const row = await client
    .from('employee_memberships')
    .select('organization_id')
    .eq('user_id', data.user.id)
    .eq('active', true)
    .maybeSingle();
  return row.error || !row.data ? null : { client, user: data.user, org: row.data.organization_id };
}
