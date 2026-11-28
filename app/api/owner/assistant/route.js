import { createBubblesHandler } from '../../../../lib/server/bubbles-handler.mjs';
import { sessionClient, currentOrganization, ownerLoginEnabled } from '../../../../lib/server/supabase';
import { adminRpc } from '../../../../lib/server/access';
import { error } from '../../../../lib/server/http.mjs';
import { createProviderKeyVault } from '../../../../lib/server/provider-key-vault.mjs';
import { keyringFromEnv } from '../../../../lib/server/envelope-vault.mjs';
import { loadSnapshot } from '../../../../lib/server/assistant-snapshot.mjs';
import { createSettingsStore } from '../../../../lib/server/assistant-settings-store.mjs';
import { buildSystemPrompt } from '../../../../lib/assistant-prompt.mjs';
import { settingsForPrompt } from '../../../../lib/assistant-settings-schema.mjs';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;
export async function POST(req) {
  if (!ownerLoginEnabled() || process.env.OWNER_ASSISTANT_ENABLED !== 'true')
    return error('not_configured', 503);
  const env = process.env,
    rpc = adminRpc(),
    keyring = keyringFromEnv(env);
  try {
    return await createBubblesHandler({
      env,
      rpc,
      providerKeys: rpc && keyring ? createProviderKeyVault({ keyring, rpc }) : null,
      getSessionClient: sessionClient,
      getTenantId: (session, user) =>
        currentOrganization(session, req.headers.get('x-lcj-organization'), user),
      loadSettings: async (client) =>
        (await createSettingsStore({ client, secretKey: env.ASSISTANT_SECRET_KEY }).load()).settings,
      loadSnapshot,
      buildSystemPrompt: (settings, language, snapshot) =>
        buildSystemPrompt(settingsForPrompt(settings), { language, snapshot }),
    })(req);
  } catch {
    return error('unavailable', 503);
  }
}
