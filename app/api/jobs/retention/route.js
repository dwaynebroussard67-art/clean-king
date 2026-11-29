import { adminClient, organizationByOrigin } from '../../../../lib/server/supabase';
import { jobAuthorized } from '../../../../lib/server/job-auth.mjs';
import { json, error } from '../../../../lib/server/http.mjs';
export const dynamic = 'force-dynamic';
export async function GET(req) {
  if (!jobAuthorized(req, process.env.CRON_SECRET)) return error('unauthorized', 401);
  try {
    const c = adminClient();
    const clean = await c.rpc('clean_rate_limits');
    if (clean.error) throw Error();
    if (process.env.RETENTION_ENABLED !== 'true') return json({ purge: false });
    const org = await organizationByOrigin(process.env.APP_ORIGIN),
      months = Number(process.env.INTAKE_RETENTION_MONTHS || 12);
    if (!org || !Number.isInteger(months) || months < 1 || months > 120) throw Error();
    const r = await c.rpc('purge_expired_intake', { p_org: org.id, p_months: months });
    if (r.error) throw Error();
    return json({ purge: true, counts: r.data[0] });
  } catch {
    return error('retention_unavailable', 503);
  }
}
