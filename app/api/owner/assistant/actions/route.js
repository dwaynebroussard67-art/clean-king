import { NextResponse } from 'next/server';
import { sessionClient, adminClient, ownerLoginEnabled } from '../../../../../lib/server/supabase.js';
import { executeBubblesAction, BUBBLES_ACTIONS } from '../../../../../lib/server/bubbles-actions.mjs';
import { readBoundedJson, sameOriginRequest } from '../../../../../lib/server/onboarding-auth.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

async function resolveOwnerContext() {
  if (!ownerLoginEnabled() || process.env.OWNER_ASSISTANT_ENABLED !== 'true') {
    return { error: 'disabled', status: 503 };
  }

  const session = await sessionClient();
  if (!session) return { error: 'not_configured', status: 503 };
  const { data: { user }, error: userError } = await session.auth.getUser();
  if (userError || !user) return { error: 'sign_in', status: 401 };

  const { data: memberships } = await session
    .from('owner_memberships')
    .select('organization_id')
    .eq('user_id', user.id)
    .eq('active', true)
    .limit(1);

  const organizationId = memberships?.[0]?.organization_id ?? null;
  if (!organizationId) return { error: 'not_authorized', status: 403 };

  return { session, user, organizationId };
}

const READ_ONLY_ACTIONS = new Set(['get_briefing', 'list_applicants', 'list_quotes', 'list_onboarding', 'recall_memories']);

export async function GET(request) {
  const ctx = await resolveOwnerContext();
  if (ctx.error) return NextResponse.json({ ok: false, error: ctx.error }, { status: ctx.status, headers: NO_STORE });

  const { searchParams } = new URL(request.url);
  const action = searchParams.get('action') || 'get_briefing';
  if (!READ_ONLY_ACTIONS.has(action)) {
    return NextResponse.json({ ok: false, error: 'unknown_action' }, { status: 400, headers: NO_STORE });
  }

  const result = await executeBubblesAction({
    session: ctx.session,
    user: ctx.user,
    organizationId: ctx.organizationId,
    action,
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 400, headers: NO_STORE });
}

export async function POST(request) {
  if (!sameOriginRequest(request)) {
    return NextResponse.json({ ok: false, error: 'rejected' }, { status: 403, headers: NO_STORE });
  }

  const ctx = await resolveOwnerContext();
  if (ctx.error) return NextResponse.json({ ok: false, error: ctx.error }, { status: ctx.status, headers: NO_STORE });

  const parsed = await readBoundedJson(request, 8192);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status, headers: NO_STORE });
  }

  const { action, payload } = parsed.body ?? {};
  if (!BUBBLES_ACTIONS.includes(action)) {
    return NextResponse.json({ ok: false, error: 'unknown_action' }, { status: 400, headers: NO_STORE });
  }

  const result = await executeBubblesAction({
    session: ctx.session,
    user: ctx.user,
    organizationId: ctx.organizationId,
    action,
    payload: payload ?? {},
  });

  const admin = adminClient();
  if (admin && result.ok && !READ_ONLY_ACTIONS.has(action)) {
    await admin.from('assistant_action_audit').insert({
      tenant_id: ctx.organizationId,
      action_type: action,
      proposal: payload ?? {},
      decision: 'approved',
      result: result.data ?? {},
      actor_id: ctx.user.id,
      actor_role: 'owner',
    }).catch(() => {});
  }

  return NextResponse.json(result, { status: result.ok ? 200 : 400, headers: NO_STORE });
}
