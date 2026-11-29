/**
 * Public employee onboarding endpoint (WP-G2).
 * Accessed via a one-time token issued by the owner.
 * GET /api/onboarding/employee?token=... — describe requested fields (metadata only)
 * POST /api/onboarding/employee — submit tier-2 values via token
 * No authentication required; the token is the authorization.
 */

import { keyringFromEnv } from '../../../../lib/server/envelope-vault.mjs';
import { describeEmployeeLink, submitEmployeeLink } from '../../../../lib/server/onboarding-employee-link.mjs';
import { rateLimitCheck } from '../../../../lib/server/rate-limit.mjs';
import {
  jsonNoStore,
  makeAdminRpc,
  readBoundedJson,
  sameOriginRequest,
} from '../../../../lib/server/onboarding-auth.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function clientKey(request) {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',', 1)[0]?.trim();
  return forwarded || 'anonymous';
}

export async function GET(request) {
  if (!rateLimitCheck(clientKey(request), 'employee_link_describe', { max: 30 }).ok) {
    return jsonNoStore({ error: 'rate_limited' }, 429);
  }

  const rpc = makeAdminRpc();
  if (!rpc) return jsonNoStore({ error: 'not_configured' }, 503);

  const token = new URL(request.url).searchParams.get('token');
  if (!token || typeof token !== 'string') {
    return jsonNoStore({ error: 'missing_token' }, 400);
  }

  try {
    const result = await describeEmployeeLink({ rpc, token });
    if (!result.ok) return jsonNoStore({ error: result.error }, 400);
    return jsonNoStore({ ok: true, fields: result.fields });
  } catch {
    return jsonNoStore({ error: 'describe_failed' }, 500);
  }
}

export async function POST(request) {
  if (!sameOriginRequest(request)) return jsonNoStore({ error: 'rejected' }, 403);

  if (!rateLimitCheck(clientKey(request), 'employee_link_submit', { max: 10 }).ok) {
    return jsonNoStore({ error: 'rate_limited' }, 429);
  }

  const rpc = makeAdminRpc();
  const keyring = keyringFromEnv();
  if (!rpc || !keyring) return jsonNoStore({ error: 'not_configured' }, 503);

  const parsed = await readBoundedJson(request, 8192);
  if (!parsed.ok) return jsonNoStore({ error: parsed.error }, parsed.status);

  const { token, values } = parsed.body ?? {};
  if (!token || typeof token !== 'string' || !values || typeof values !== 'object' || Array.isArray(values)) {
    return jsonNoStore({ error: 'missing_token_or_values' }, 400);
  }

  try {
    const result = await submitEmployeeLink({ rpc, keyring, token, values });
    if (!result.ok) return jsonNoStore({ error: result.error, fields: result.fields }, 400);
    return jsonNoStore({ ok: true, stored: result.stored });
  } catch {
    return jsonNoStore({ error: 'submit_failed' }, 500);
  }
}
