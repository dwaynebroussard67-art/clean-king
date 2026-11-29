import 'server-only';
import { createSettingsStore } from './assistant-settings-store.mjs';
import { ownerLoginEnabled, sessionClient } from './supabase.js';

export async function getAuthorizedAssistantContext() {
  if (!ownerLoginEnabled()) return null;
  const session = await sessionClient();
  if (!session) return null;

  const { data, error } = await session.auth.getUser();
  const user = data?.user;
  if (error || !user?.id) return null;

  const { data: membership, error: membershipError } = await session
    .from('owner_memberships')
    .select('user_id, organization_id')
    .eq('user_id', user.id)
    .eq('active', true)
    .limit(1)
    .maybeSingle();
  if (membershipError || !membership) return null;

  return {
    user,
    organizationId: membership.organization_id,
    store: createSettingsStore({
      client: session,
      secretKey: process.env.ASSISTANT_SECRET_KEY,
    }),
  };
}
