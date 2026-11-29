import { keyringFromEnv } from '../../../../../lib/server/envelope-vault.mjs';
import { revealSensitiveItem } from '../../../../../lib/server/onboarding-sensitive.mjs';
import { rateLimitCheck } from '../../../../../lib/server/rate-limit.mjs';
import {
  jsonNoStore,
  makeAdminRpc,
  readBoundedJson,
  resolveAuthorizedOwner,
  sameOriginRequest,
  verifiedStepUpTimestamp,
} from '../../../../../lib/server/onboarding-auth.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  if (!sameOriginRequest(request)) return jsonNoStore({ error: 'rejected' }, 403);

  const auth = await resolveAuthorizedOwner();
  if (!auth.ok) return auth.response;

  if (!rateLimitCheck(auth.tenantId, 'vault_reveal', { max: 5 }).ok) {
    return jsonNoStore({ error: 'rate_limited' }, 429);
  }

  const rpc = makeAdminRpc();
  const keyring = keyringFromEnv();
  if (!rpc || !keyring) return jsonNoStore({ error: 'not_configured' }, 503);

  const parsed = await readBoundedJson(request, 4096);
  if (!parsed.ok) return jsonNoStore({ error: parsed.error }, parsed.status);

  const { itemId, reason } = parsed.body ?? {};
  if (typeof itemId !== 'string' || !itemId || typeof reason !== 'string' || reason.trim().length < 5) {
    return jsonNoStore({ error: 'missing_fields' }, 400);
  }

  // Never trust client-supplied stepUpAt: derive recency solely from verified MFA session claims.
  const stepUpAt = await verifiedStepUpTimestamp(auth.session);
  if (stepUpAt === null) {
    return jsonNoStore({ error: 'step_up_required' }, 403);
  }

  try {
    const result = await revealSensitiveItem({
      rpc,
      keyring,
      orgId: auth.tenantId,
      actorId: auth.user.id,
      itemId,
      reason: reason.trim(),
      stepUpAt,
      now: Date.now,
    });
    if (!result.ok) return jsonNoStore({ error: result.error }, 403);
    return jsonNoStore({ ok: true, value: result.value });
  } catch {
    return jsonNoStore({ error: 'reveal_failed' }, 500);
  }
}
