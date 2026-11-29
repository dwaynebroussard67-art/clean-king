import { deleteSensitiveItem } from '../../../../../lib/server/onboarding-sensitive.mjs';
import { rateLimitCheck } from '../../../../../lib/server/rate-limit.mjs';
import {
  jsonNoStore,
  makeAdminRpc,
  resolveAuthorizedOwner,
  sameOriginRequest,
} from '../../../../../lib/server/onboarding-auth.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function DELETE(request) {
  if (!sameOriginRequest(request)) return jsonNoStore({ error: 'rejected' }, 403);

  const auth = await resolveAuthorizedOwner();
  if (!auth.ok) return auth.response;

  if (!rateLimitCheck(auth.tenantId, 'vault_revoke', { max: 10 }).ok) {
    return jsonNoStore({ error: 'rate_limited' }, 429);
  }

  const rpc = makeAdminRpc();
  if (!rpc) return jsonNoStore({ error: 'not_configured' }, 503);

  const { searchParams } = new URL(request.url);
  const itemId = searchParams.get('id');
  const reason = (searchParams.get('reason') || 'owner_revocation').slice(0, 200);
  if (!itemId) return jsonNoStore({ error: 'missing_id' }, 400);

  try {
    const ok = await deleteSensitiveItem({
      rpc,
      orgId: auth.tenantId,
      actorId: auth.user.id,
      itemId,
      reason,
    });
    return jsonNoStore({ ok: !!ok });
  } catch {
    return jsonNoStore({ error: 'revoke_failed' }, 500);
  }
}
