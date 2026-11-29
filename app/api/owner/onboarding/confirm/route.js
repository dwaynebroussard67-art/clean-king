import { confirmOnboardingItems } from '../../../../../lib/server/onboarding-items.mjs';
import { rateLimitCheck } from '../../../../../lib/server/rate-limit.mjs';
import {
  jsonNoStore,
  makeSessionRpc,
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

  if (!rateLimitCheck(auth.tenantId, 'onboarding_confirm', { max: 20 }).ok) {
    return jsonNoStore({ error: 'rate_limited' }, 429);
  }

  // confirm_onboarding_items is granted to `authenticated` (NOT service_role) so auth.uid() resolves inside SQL.
  const rpc = makeSessionRpc(auth.session);
  if (!rpc) return jsonNoStore({ error: 'not_configured' }, 503);

  const parsed = await readBoundedJson(request, 8192);
  if (!parsed.ok) return jsonNoStore({ error: parsed.error }, parsed.status);

  const fieldKeys = parsed.body && Array.isArray(parsed.body.field_keys)
    ? parsed.body.field_keys.filter((k) => typeof k === 'string' && /^[a-z_]{3,40}$/.test(k)).slice(0, 60)
    : null;

  try {
    const count = await confirmOnboardingItems({ rpc, fieldKeys });
    return jsonNoStore({ confirmed: count });
  } catch {
    return jsonNoStore({ error: 'confirm_failed' }, 500);
  }
}
