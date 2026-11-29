import { keyringFromEnv } from '../../../../../lib/server/envelope-vault.mjs';
import { storeSensitiveItem } from '../../../../../lib/server/onboarding-sensitive.mjs';
import { rateLimitCheck } from '../../../../../lib/server/rate-limit.mjs';
import {
  jsonNoStore,
  makeAdminRpc,
  readBoundedJson,
  resolveAuthorizedOwner,
  sameOriginRequest,
} from '../../../../../lib/server/onboarding-auth.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  if (!sameOriginRequest(request)) return jsonNoStore({ error: 'rejected' }, 403);

  const auth = await resolveAuthorizedOwner();
  if (!auth.ok) return auth.response;

  if (!rateLimitCheck(auth.tenantId, 'vault_store', { max: 15 }).ok) {
    return jsonNoStore({ error: 'rate_limited' }, 429);
  }

  const rpc = makeAdminRpc();
  const keyring = keyringFromEnv();
  if (!rpc || !keyring) return jsonNoStore({ error: 'not_configured' }, 503);

  const parsed = await readBoundedJson(request, 8192);
  if (!parsed.ok) return jsonNoStore({ error: parsed.error }, parsed.status);

  const { subjectKey, fieldKey, value } = parsed.body ?? {};
  if (typeof subjectKey !== 'string' || !subjectKey || typeof fieldKey !== 'string' || !fieldKey || typeof value !== 'string') {
    return jsonNoStore({ error: 'missing_fields' }, 400);
  }

  try {
    const result = await storeSensitiveItem({
      rpc,
      keyring,
      orgId: auth.tenantId,
      actorId: auth.user.id,
      subjectKey,
      fieldKey,
      value,
    });
    if (!result.ok) return jsonNoStore({ error: result.error }, 400);
    return jsonNoStore({ ok: true, id: result.id, mask: result.mask });
  } catch {
    return jsonNoStore({ error: 'store_failed' }, 500);
  }
}
