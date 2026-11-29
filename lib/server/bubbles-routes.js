import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { originFrom, supabaseConfigFrom } from '../auth-config.mjs';
import { keyringFromEnv } from './envelope-vault.mjs';
import { adminClient, sessionClient, ownerLoginEnabled } from './supabase';
import { loadSnapshot } from './assistant-snapshot.mjs';
import { createBubblesService } from './bubbles-live.mjs';

export function bubblesBinding(host) {
  const env = process.env,
    origin = originFrom(env),
    db = supabaseConfigFrom(env);
  if (
    env.OWNER_ASSISTANT_ENABLED !== 'true' ||
    !origin ||
    origin.host !== host ||
    !db ||
    !env.SUPABASE_SERVICE_ROLE_KEY
  )
    return null;
  return { ...db, origin: origin.origin, serviceKey: env.SUPABASE_SERVICE_ROLE_KEY };
}
export async function bubblesRpc(name, args) {
  const db = adminClient();
  if (!db) throw Error();
  const { data, error } = await db.rpc(name, args);
  if (error) throw Error();
  return data;
}
export async function bubblesOwner(req, cfg) {
  const token = req.headers.get('authorization')?.match(/^Bearer ([\w.-]{10,8192})$/)?.[1];
  if (req.headers.has('authorization') && !token) return null;
  const db = token
    ? createClient(cfg.url, cfg.key, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { headers: { Authorization: `Bearer ${token}` } },
      })
    : ownerLoginEnabled()
      ? await sessionClient()
      : null;
  if (!db) return null;
  const { data, error } = await db.auth.getUser(token || undefined);
  if (error || !data?.user?.id) return null;
  const check = await db.rpc('bubbles_owner_access', { p_origin: cfg.origin });
  if (check.error) return { error: 'setup' };
  return check.data?.step === 'ready' && check.data.org
    ? { client: db, id: data.user.id, org: check.data.org }
    : { error: check.data?.step === 'factor' ? 'factor_required' : 'not_authorized' };
}
export const bubblesRoute = createBubblesService({
  binding: bubblesBinding,
  ring: () => keyringFromEnv(),
  owner: bubblesOwner,
  rpc: bubblesRpc,
  counts: (owner) => loadSnapshot(owner.client, { counts: true, emailHealth: false }, owner.org),
});
