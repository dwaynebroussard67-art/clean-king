import { getAuthorizedAssistantContext } from '../../../../../lib/server/owner-assistant-access';
import { adminRpc } from '../../../../../lib/server/access';
import { json, error, readBody, sameOrigin } from '../../../../../lib/server/http.mjs';
import { executeBubblesAction, BUBBLES_ACTIONS } from '../../../../../lib/server/bubbles-actions.mjs';
export const dynamic = 'force-dynamic';
async function handle(req) {
  if (process.env.OWNER_ASSISTANT_ENABLED !== 'true') return error('not_configured', 503);
  if (req.method === 'POST' && !sameOrigin(req)) return error('origin', 403);
  try {
    const a = await getAuthorizedAssistantContext(req.headers.get('x-lcj-organization'));
    if (!a) return error('sign_in', 401);
    if (!(await a.store.load()).settings.enabled) return error('disabled', 503);
    let b;
    try {
      b =
        req.method === 'POST'
          ? await readBody(req)
          : { action: new URL(req.url).searchParams.get('action') || 'get_briefing' };
    } catch {
      return error('invalid_request', 400);
    }
    if (
      !BUBBLES_ACTIONS.includes(b.action) ||
      (req.method === 'GET' &&
        !['get_briefing', 'recall_memories'].includes(b.action) &&
        !b.action.startsWith('list_'))
    )
      return error('invalid_action', 400);
    const result = await executeBubblesAction({
      session: a.client,
      user: a.user,
      organizationId: a.org,
      action: b.action,
      payload: b.payload ?? {},
      rpc: adminRpc(),
    });
    // Existing business triggers audit changes. Do not copy prompts, values or responses to an audit log.
    return json(result, result.ok ? 200 : 400);
  } catch {
    return error('unavailable', 503);
  }
}
export const GET = handle;
export const POST = handle;
