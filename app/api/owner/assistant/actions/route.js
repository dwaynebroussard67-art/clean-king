import { bubblesBinding, bubblesOwner, bubblesRpc } from '../../../../../lib/server/bubbles-routes';
import { ownerLoginEnabled } from '../../../../../lib/server/supabase';
import { json, error, readBody } from '../../../../../lib/server/http.mjs';
import { executeBubblesAction, BUBBLES_ACTIONS } from '../../../../../lib/server/bubbles-actions.mjs';
// Manual controls only. Neither model endpoint dispatches actions or receives these results.
export async function POST(req) {
  const cfg = bubblesBinding(req.headers.get('host'));
  if (!cfg || !ownerLoginEnabled()) return error('disabled', 503);
  if (req.headers.get('origin') !== cfg.origin) return error('origin', 403);
  try {
    const a = await bubblesOwner(req, cfg);
    if (!a?.id) return error('not_authorized', 403);
    const settings = await bubblesRpc('bubbles_admin_settings', { p_origin: cfg.origin, p_actor: a.id });
    if (settings?.ownerOn !== true) return error('disabled', 503);
    let b;
    try {
      b = await readBody(req, 4096);
    } catch {
      return error('invalid_request', 400);
    }
    if (!BUBBLES_ACTIONS.includes(b.action)) return error('invalid_action', 400);
    const read = ['get_briefing', 'recall_memories'].includes(b.action) || b.action.startsWith('list_');
    if (!read && b.confirmed !== true) return error('confirmation_required', 400);
    const r = await executeBubblesAction({
      session: a.client,
      user: { id: a.id },
      organizationId: a.org,
      action: b.action,
      payload: b.payload ?? {},
    });
    return json(r, r.ok ? 200 : 400);
  } catch {
    return error('unavailable', 503);
  }
}
