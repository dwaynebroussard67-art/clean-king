import { createBubblesHandler } from '../../../../lib/server/bubbles-handler.mjs';
import { sessionClient, adminClient } from '../../../../lib/server/supabase.js';
import { createProviderKeyVault } from '../../../../lib/server/provider-key-vault.mjs';
import { keyringFromEnv } from '../../../../lib/server/envelope-vault.mjs';
import { loadSnapshot } from '../../../../lib/server/assistant-snapshot.mjs';
import { createSettingsStore } from '../../../../lib/server/assistant-settings-store.mjs';
import { buildSystemPrompt } from '../../../../lib/assistant-prompt.mjs';
import { settingsForPrompt } from '../../../../lib/assistant-settings-schema.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Get the current tenant/organization for the authenticated user.
 * Uses the owner_memberships table to find the user's active franchise.
 */
async function getTenantId(session, user) {
  if (!session || !user) return null;
  const { data: memberships } = await session
    .from('owner_memberships')
    .select('organization_id')
    .eq('user_id', user.id)
    .eq('active', true)
    .limit(1);
  if (memberships?.length > 0) {
    return memberships[0].organization_id;
  }
  return null;
}

/**
 * Load assistant settings for the tenant.
 */
async function loadSettings(session) {
  const store = createSettingsStore({
    client: session,
    secretKey: process.env.ASSISTANT_SECRET_KEY,
  });
  const loaded = await store.load();
  return loaded?.settings ?? loaded;
}

/** Service-role RPC caller returning `{ data, error }` as expected by bubbles-handler & provider-key-vault. */
function makeRpc() {
  const admin = adminClient();
  if (!admin) return null;
  return async (name, args) => admin.rpc(name, args);
}

export async function POST(request) {
  if (process.env.OWNER_ASSISTANT_ENABLED !== 'true') {
    return Response.json(
      { error: 'disabled', reason: 'assistant_disabled' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const rpc = makeRpc();
  const keyring = keyringFromEnv(process.env);
  const providerKeys = keyring && rpc ? createProviderKeyVault({ keyring, rpc }) : null;

  const handle = createBubblesHandler({
    env: process.env,
    getSessionClient: sessionClient,
    getTenantId,
    loadSettings,
    loadSnapshot,
    buildSystemPrompt: (settings, language, snapshot) =>
      buildSystemPrompt(settingsForPrompt(settings), { language, snapshot }),
    providerKeys,
    rpc,
  });

  return handle(request);
}
