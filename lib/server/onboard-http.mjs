import { z } from 'zod';
import { json, error, readBody } from './http.mjs';
import { tooMany } from './rate-limit.mjs';
import { issueEmployeeLink, describeEmployeeLink, submitEmployeeLink } from './onboarding-employee-link.mjs';
import { deleteSensitiveItem, revealSensitiveItem, storeSensitiveItem } from './onboarding-sensitive.mjs';
import { fieldDef, checkValue, employeeEntryFields, FRANCHISE_MANIFEST } from '../onboarding/manifest.mjs';
const fields = employeeEntryFields(),
  uuid = z.uuid(),
  tokenPattern = /^[\w-]{43}$/;
export const reasons = [
  'payroll_verification',
  'identity_verification',
  'employee_requested',
  'retention_expired',
];
const reason = z.enum(reasons);
export function employeeEndpoint({ allowed, adminRpc, keyring, origin }) {
  return async (req) => {
    if (!(await allowed(req))) return tooMany();
    if (new URL(req.url).search) return error('invalid_request', 400);
    if (req.method === 'POST' && req.headers.get('origin') !== origin()) return error('origin', 403);
    try {
      let b;
      try {
        b = req.method === 'GET' ? {} : await readBody(req);
      } catch {
        return error('invalid_request', 400);
      }
      const token = req.headers.get('authorization')?.match(/^Bearer ([\w-]{43})$/)?.[1] ?? b.token;
      if (!tokenPattern.test(token || '')) return error('link_invalid', 400);
      const rpc = adminRpc();
      if (!rpc) return error('not_configured', 503);
      if (req.method === 'GET' || b.action === 'describe') {
        const d = await describeEmployeeLink({ rpc, token });
        return d.ok ? json({ fields: d.fields }) : error(d.error, 400);
      }
      const ring = keyring();
      if (!ring) return error('not_configured', 503);
      if (!b.values || typeof b.values !== 'object' || Array.isArray(b.values))
        return error('invalid_values', 400);
      const r = await submitEmployeeLink({ rpc, keyring: ring, token, values: b.values });
      return r.ok ? json({ ok: true }) : error(r.error, 400);
    } catch {
      return error('onboarding_unavailable', 503);
    }
  };
}
export function ownerEndpoint(operation, { access, adminRpc, keyring, origin, now = Date.now }) {
  return async (req) => {
    if (req.method !== 'GET' && (!origin() || req.headers.get('origin') !== origin()))
      return error('origin', 403);
    try {
      const ctx = await access(req.headers.get('x-lcj-organization'));
      if (!ctx) return error('sign_in', 401);
      const { org, user, client } = ctx;
      const base = { orgId: org, actorId: user.id };
      if (req.method === 'GET') {
        const { data, error: e } = await client
          .from('sensitive_items')
          .select('id,subject_key,field_key,mask')
          .eq('organization_id', org)
          .order('updated_at', { ascending: false });
        return e
          ? error('metadata_unavailable', 503)
          : json({
              fields: FRANCHISE_MANIFEST.fields.map(({ key, label, tier, subject }) => ({
                key,
                label,
                tier,
                subject,
              })),
              items: data,
            });
      }
      let b;
      try {
        b = await readBody(req);
      } catch {
        return error('invalid_request', 400);
      }
      let claims;
      if (['sensitive', 'reveal', 'revoke'].includes(operation)) {
        const checked = await client.auth.getClaims();
        claims = checked.data?.claims;
        if (
          checked.error ||
          claims?.sub !== user.id ||
          claims?.aal !== 'aal2' ||
          !claims.amr?.some((x) => ['mfa/totp', 'totp'].includes(x.method)) ||
          !user.factors?.some((x) => x.factor_type === 'totp' && x.status === 'verified')
        )
          return error('mfa_required', 403);
      }
      if (operation === 'confirm') {
        const {data, error:e}=await client.rpc('confirm_my_org_onboarding',{p_org:org,p_fields:b.fieldKeys??null});
        return !e && Number.isInteger(data)?json({ok:true,count:data}):error('not_confirmed',403);
      }
      const rpc = adminRpc();
      if (!rpc) return error('not_configured', 503);
      if (operation === 'employee-link') {
        if (
          !uuid.safeParse(b.employeeKey).success ||
          !Array.isArray(b.fieldKeys) ||
          !b.fieldKeys.length ||
          b.fieldKeys.length > fields.length ||
          b.fieldKeys.some((k) => !fields.includes(k))
        )
          return error('bad_request', 400);
        const roster = await rpc('scan_roster', { p_org: org, p_actor: user.id });
        if (!roster?.some((m) => m.user_id === b.employeeKey)) return error('unknown_worker', 400);
        const r = await issueEmployeeLink({
          ...base,
          rpc,
          employeeKey: b.employeeKey,
          fieldKeys: [...new Set(b.fieldKeys)],
          ttlHours: 24,
        });
        return r.ok ? json({ token: r.token }) : error('bad_request', 400);
      }
      if (operation === 'revoke') {
        if (!uuid.safeParse(b.itemId).success || !reason.safeParse(b.reason).success)
          return error('bad_request', 400);
        return (await deleteSensitiveItem({ ...base, rpc, itemId: b.itemId, reason: b.reason }))
          ? json({ ok: true })
          : error('not_found', 404);
      }
      if (operation === 'sensitive' || operation === 'reveal') {
        const ring = keyring();
        if (!ring) return error('not_configured', 503);
        if (operation === 'reveal') {
          if (!uuid.safeParse(b.itemId).success || !reason.safeParse(b.reason).success)
            return error('reason_required', 400);
          const times = (claims.amr || [])
            .filter(
              (x) => ['otp', 'magiclink', 'password'].includes(x.method) && Number.isFinite(x.timestamp),
            )
            .map((x) => x.timestamp * 1000);
          // Both the provider's verified user and THIS signed session must have freshly signed in.
          const stepUpAt = Math.min(Date.parse(user.last_sign_in_at), Math.max(...times));
          if (!Number.isFinite(stepUpAt)) return error('step_up_required', 403);
          const r = await revealSensitiveItem({
            ...base,
            rpc,
            keyring: ring,
            itemId: b.itemId,
            reason: b.reason,
            stepUpAt,
            now,
          });
          return r.ok ? json({ value: r.value }) : error(r.error, r.error === 'step_up_required' ? 403 : 404);
        }
        const def = fieldDef(b.fieldKey);
        if (!def || def.tier !== 2 || def.employeeEntry || b.subjectKey !== def.subject)
          return error('bad_request', 400);
        const r = await storeSensitiveItem({
          ...base,
          rpc,
          keyring: ring,
          subjectKey: def.subject,
          fieldKey: def.key,
          value: b.value,
        });
        return r.ok ? json({ id: r.id, mask: r.mask }) : error('invalid_value', 400);
      }
      if (!Array.isArray(b.items) || !b.items.length || b.items.length > 100)
        return error('bad_request', 400);
      const items = [];
      for (const i of b.items) {
        const def = fieldDef(i?.field_key);
        if (!def || def.tier > 1 || !checkValue(def.key, i.value).ok) return error('invalid_fields', 400);
        items.push({
          field_key: def.key,
          subject_key: i.subject_key,
          tier: def.tier,
          value: checkValue(def.key, i.value).value,
        });
      }
      await rpc('upsert_onboarding_items', {
        p_org: org,
        p_actor: user.id,
        p_source: 'admin_entry',
        p_items: items,
      });
      return json({ ok: true });
    } catch {
      return error('onboarding_unavailable', 503);
    }
  };
}
