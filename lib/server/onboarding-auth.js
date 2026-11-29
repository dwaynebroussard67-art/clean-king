import 'server-only';
import { adminClient, ownerLoginEnabled, sessionClient } from './supabase.js';
import { supabaseRpc } from './onboarding-vault-handler.mjs';

const BODY_LIMIT = 16384;

export function jsonNoStore(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function sameOriginRequest(request, env = process.env) {
  if (!env.APP_ORIGIN) return false;
  return request.headers.get('origin') === env.APP_ORIGIN;
}

export async function readBoundedJson(request, maxBytes = BODY_LIMIT) {
  const ct = request.headers.get('content-type')?.split(';', 1)[0]?.trim()?.toLowerCase();
  if (ct !== 'application/json') return { ok: false, status: 415, error: 'unsupported_media_type' };

  const declared = request.headers.get('content-length');
  if (declared && /^\d+$/.test(declared) && Number(declared) > maxBytes) {
    return { ok: false, status: 413, error: 'too_large' };
  }

  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
      return { ok: false, status: 413, error: 'too_large' };
    }
    return { ok: true, body: JSON.parse(raw) };
  } catch {
    return { ok: false, status: 400, error: 'invalid_json' };
  }
}

export function makeAdminRpc() {
  const admin = adminClient();
  return admin ? supabaseRpc(admin) : null;
}

export function makeSessionRpc(session) {
  if (!session) return null;
  return async (name, args) => {
    const { data, error } = await session.rpc(name, args);
    if (error) throw new Error(`rpc_failed:${name}`);
    return data;
  };
}

export async function resolveAuthorizedOwner() {
  if (!ownerLoginEnabled()) {
    return { ok: false, response: jsonNoStore({ error: 'disabled' }, 503) };
  }

  const session = await sessionClient();
  if (!session) {
    return { ok: false, response: jsonNoStore({ error: 'sign_in' }, 401) };
  }

  let user;
  try {
    const { data, error } = await session.auth.getUser();
    user = data?.user;
    if (error || !user?.id) {
      return { ok: false, response: jsonNoStore({ error: 'sign_in' }, 401) };
    }
  } catch {
    return { ok: false, response: jsonNoStore({ error: 'sign_in' }, 401) };
  }

  const { data: memberships, error: mError } = await session
    .from('owner_memberships')
    .select('organization_id')
    .eq('user_id', user.id)
    .eq('role', 'owner')
    .eq('active', true)
    .limit(1);

  const tenantId = !mError && memberships?.length > 0 ? memberships[0].organization_id : null;
  if (!tenantId) {
    return { ok: false, response: jsonNoStore({ error: 'not_authorized' }, 403) };
  }

  return { ok: true, session, user, tenantId };
}

/**
 * Derive verified step-up authentication timestamp (epoch ms) strictly from the
 * server-verified Supabase session / MFA claims — NEVER from client request JSON.
 * Requires MFA assurance level `aal2` when available, or a recent verified MFA AMR claim.
 */
export async function verifiedStepUpTimestamp(session) {
  if (!session?.auth) return null;
  try {
    if (typeof session.auth.mfa?.getAuthenticatorAssuranceLevel === 'function') {
      const { data: aal } = await session.auth.mfa.getAuthenticatorAssuranceLevel();
      if (!aal || aal.currentLevel !== 'aal2') return null;
      const methods = Array.isArray(aal.currentAuthenticationMethods) ? aal.currentAuthenticationMethods : [];
      const mfaTimes = methods
        .filter((m) => m && typeof m.method === 'string' && (m.method.includes('mfa') || m.method === 'totp' || m.method === 'webauthn'))
        .map((m) => (typeof m.timestamp === 'number' ? m.timestamp * 1000 : Date.parse(m.timestamp || '')))
        .filter(Number.isFinite);
      if (mfaTimes.length > 0) return Math.max(...mfaTimes);
    }
  } catch {
    return null;
  }
  return null;
}
