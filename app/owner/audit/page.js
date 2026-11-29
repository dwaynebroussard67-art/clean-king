import { redirect } from 'next/navigation';
import Link from 'next/link';
import PublicHeader from '../../public/header';
import { ownerLoginEnabled, sessionClient } from '../../../lib/server/supabase';
import { signOut } from '../actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Audit log', robots: { index: false, follow: false } };

const short = (value) => (typeof value === 'string' && value.length > 13 ? `${value.slice(0, 8)}…${value.slice(-4)}` : value ?? '—');
const detailsText = (details) => {
  try {
    const text = JSON.stringify(details ?? {});
    return text.length > 280 ? `${text.slice(0, 280)}…` : text;
  } catch {
    return '[unprintable details]';
  }
};

/**
 * Owner audit view. Read-only, franchise-scoped by RLS (owns_organization), no data
 * beyond what the audit triggers record (status/clearance transitions, referral and
 * onboarding actions). Global emergency-stop events carry no organization and are
 * intentionally not listed here. Print-friendly via @media print rules in globals.css.
 */
export default async function Audit({ searchParams }) {
  if (!ownerLoginEnabled()) redirect('/owner/login');
  const client = await sessionClient();
  if (!client) redirect('/owner/login');
  const { data: { user } = {}, error } = await client.auth.getUser();
  if (error || !user) redirect('/owner/login');
  const params = await searchParams;

  const { data: memberships, error: mError } = await client
    .from('owner_memberships').select('organization_id, role, active')
    .eq('user_id', user.id).eq('active', true);
  if (mError || !memberships || memberships.length === 0) redirect('/not-approved');

  const orgIds = memberships.map((m) => m.organization_id);
  const { data: orgs } = await client
    .from('organizations').select('id, name, slug, status')
    .in('id', orgIds);
  if (!orgs || orgs.length === 0) redirect('/not-approved');
  const requestedOrg = typeof params.org === 'string' ? params.org : null;
  const selectedOrgId = requestedOrg && orgIds.includes(requestedOrg) && orgs.some((o) => o.id === requestedOrg)
    ? requestedOrg
    : (orgs.find((o) => o.status === 'active') ?? orgs[0]).id;
  const selectedOrg = orgs.find((o) => o.id === selectedOrgId);

  const { data: entries, error: auditError } = await client
    .from('audit_log')
    .select('id, created_at, action, entity_type, entity_id, actor_id, details')
    .eq('organization_id', selectedOrgId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(100);

  return <div className="public-page audit-page"><PublicHeader showLanguageSwitch={false} /><main className="owner-main audit-main">
    <div className="owner-heading"><div>
      <div className="mini-label">OWNER WORKSPACE · AUDIT LOG</div>
      <h1>Audit log.</h1>
      <p className="public-intro">{`Latest 100 events for ${selectedOrg?.name ?? 'this business'}. Read-only.`}</p>
    </div><div className="owner-heading-actions no-print"><Link className="btn light" href={requestedOrg ? `/owner?org=${selectedOrgId}` : '/owner'}>Back to inbox</Link><form action={signOut}><button className="btn light">Sign out</button></form></div></div>
    <div className="inline-notice no-print">Applicant phone numbers and names never appear here — only status/clearance actions, referral and onboarding events.</div>
    {auditError
      ? <p className="form-error" role="alert">The audit log could not be loaded.</p>
      : <section className="owner-section audit-table-wrap" aria-label="Audit events">
          <table className="audit-table">
            <thead><tr><th>When</th><th>Action</th><th>Entity</th><th>Actor</th><th>Details</th></tr></thead>
            <tbody>
              {(entries ?? []).length === 0
                ? <tr><td colSpan={5}>No audit events for this business yet.</td></tr>
                : (entries ?? []).map((entry) => <tr key={entry.id}>
                    <td>{new Date(entry.created_at).toLocaleString('en-US', { timeZone: 'America/Chicago' })}</td>
                    <td>{entry.action}</td>
                    <td>{entry.entity_type} · {short(entry.entity_id)}</td>
                    <td>{short(entry.actor_id)}</td>
                    <td><code>{detailsText(entry.details)}</code></td>
                  </tr>)}
            </tbody>
          </table>
        </section>}
    <p className="muted no-print">Global administrative events (for example the emergency stop) are not shown on this business view.</p>
  </main></div>;
}
