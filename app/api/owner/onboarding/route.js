import { upsertOnboardingItems } from '../../../../lib/server/onboarding-items.mjs';
import { checkValue, FRANCHISE_MANIFEST, fieldsByTier, TIER } from '../../../../lib/onboarding/manifest.mjs';
import { rateLimitCheck } from '../../../../lib/server/rate-limit.mjs';
import {
  jsonNoStore,
  makeAdminRpc,
  readBoundedJson,
  resolveAuthorizedOwner,
  sameOriginRequest,
} from '../../../../lib/server/onboarding-auth.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await resolveAuthorizedOwner();
  if (!auth.ok) return auth.response;

  const fields = FRANCHISE_MANIFEST.fields.map((f) => ({
    key: f.key,
    label: f.label.en,
    tier: f.tier,
    subject: f.subject,
  }));

  return jsonNoStore({ fields, tenantId: auth.tenantId });
}

export async function POST(request) {
  if (!sameOriginRequest(request)) return jsonNoStore({ error: 'rejected' }, 403);

  const auth = await resolveAuthorizedOwner();
  if (!auth.ok) return auth.response;

  if (!rateLimitCheck(auth.tenantId, 'onboarding_upsert', { max: 20 }).ok) {
    return jsonNoStore({ error: 'rate_limited' }, 429);
  }

  const rpc = makeAdminRpc();
  if (!rpc) return jsonNoStore({ error: 'not_configured' }, 503);

  const parsed = await readBoundedJson(request, 32768);
  if (!parsed.ok) return jsonNoStore({ error: parsed.error }, parsed.status);

  if (!parsed.body || !Array.isArray(parsed.body.items) || parsed.body.items.length > 100) {
    return jsonNoStore({ error: 'invalid_items' }, 400);
  }

  const allowedDefs = new Map(
    fieldsByTier(TIER.PUBLIC)
      .concat(fieldsByTier(TIER.DELEGATED))
      .map((f) => [f.key, f])
  );

  const normalized = [];
  for (const rawItem of parsed.body.items) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const def = allowedDefs.get(rawItem.field_key);
    if (!def) continue;
    const checked = checkValue(def.key, rawItem.value);
    if (!checked.ok) return jsonNoStore({ error: 'invalid_value', field: def.key }, 400);
    const subjectKey = typeof rawItem.subject_key === 'string' && /^[a-z_]{3,20}(:[A-Za-z0-9_-]{1,64})?$/.test(rawItem.subject_key)
      ? rawItem.subject_key
      : def.subject;
    normalized.push({
      subject_key: subjectKey,
      field_key: def.key,
      tier: def.tier,
      value: checked.value,
    });
  }

  if (normalized.length === 0) {
    return jsonNoStore({ error: 'no_valid_items' }, 400);
  }

  try {
    const count = await upsertOnboardingItems({
      rpc,
      tenantId: auth.tenantId,
      actorId: auth.user.id,
      items: normalized,
    });
    return jsonNoStore({ upserted: count });
  } catch {
    return jsonNoStore({ error: 'upsert_failed' }, 500);
  }
}
