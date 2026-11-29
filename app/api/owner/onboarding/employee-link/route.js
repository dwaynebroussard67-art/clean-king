import { issueEmployeeLink } from '../../../../../lib/server/onboarding-employee-link.mjs';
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

  if (!rateLimitCheck(auth.tenantId, 'employee_link_issue', { max: 15 }).ok) {
    return jsonNoStore({ error: 'rate_limited' }, 429);
  }

  const rpc = makeAdminRpc();
  if (!rpc) return jsonNoStore({ error: 'not_configured' }, 503);

  const parsed = await readBoundedJson(request, 8192);
  if (!parsed.ok) return jsonNoStore({ error: parsed.error }, parsed.status);

  const { employeeKey, fieldKeys, ttlHours } = parsed.body ?? {};
  if (typeof employeeKey !== 'string' || !employeeKey || !Array.isArray(fieldKeys) || fieldKeys.length === 0) {
    return jsonNoStore({ error: 'missing_fields' }, 400);
  }

  try {
    const result = await issueEmployeeLink({
      rpc,
      orgId: auth.tenantId,
      actorId: auth.user.id,
      employeeKey,
      fieldKeys,
      ttlHours,
    });
    if (!result.ok) return jsonNoStore({ error: result.error }, 400);
    return jsonNoStore({
      ok: true,
      token: result.token,
      expiresAt: result.expiresAt,
      fieldKeys: result.fieldKeys,
    });
  } catch {
    return jsonNoStore({ error: 'link_failed' }, 500);
  }
}
