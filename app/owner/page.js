import {ownerOrganizations,selectedOrganization} from '../../lib/server/organization.mjs';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import PublicHeader from '../public/header';
import { ownerLoginEnabled, sessionClient } from '../../lib/server/supabase';
import { updateIntake, signOut } from './actions';
import { beforeFilter, decodeCursor, encodeCursor, ownerPageLink } from '../../lib/pagination.mjs';

export const dynamic = 'force-dynamic';

function Action({ org, type, id, field, value, children }) {
  return <form action={updateIntake}><input type="hidden" name="org" value={org}/><input type="hidden" name="type" value={type}/><input type="hidden" name="id" value={id}/><input type="hidden" name="field" value={field}/><input type="hidden" name="value" value={value}/><button className="btn light small">{children}</button></form>;
}
// Server-rendered GET form: no client JS required to switch franchises.
function OrgSwitcher({ orgs, selectedId }) {
  if (!orgs || orgs.length <= 1) return null;
  return <form className="org-switcher" method="get" action="/owner"><label className="mini-label" htmlFor="org-select">Business:</label>
    <select id="org-select" name="org" defaultValue={selectedId} aria-label="Select business">
      {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </select>
    <button className="btn light small" type="submit">Switch</button>
  </form>;
}

export default async function Owner({ searchParams }) {
  if (!ownerLoginEnabled()) redirect('/owner/login');
  const client = await sessionClient();
  if (!client) redirect('/owner/login');
  const { data: { user } = {}, error } = await client.auth.getUser();
  if (error || !user) redirect('/owner/login');
  // Multi-franchise: fetch the owner's organizations and the current selection.
  const orgs=await ownerOrganizations(client,user);
  const params=await searchParams,requestedOrg=params.org??null;
  const selectedOrgId=selectedOrganization(orgs,requestedOrg);
  if(!selectedOrgId)return <main className="public-main"><h1>Access not approved.</h1><form action={signOut}><button className="btn light">Sign out</button></form></main>;
  const selectedOrg = orgs.find((o) => o.id === selectedOrgId);
  const appCursor = decodeCursor(params.apps), leadCursor = decodeCursor(params.leads);
  const invalidCursor = (params.apps && !appCursor) || (params.leads && !leadCursor);
  const pageSize = 25;
  function pageQuery(table, cursor) {
    let query = client.from(table).select('*')
      .eq('organization_id', selectedOrgId)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(pageSize + 1);
    const filter = beforeFilter(cursor);
    return filter ? query.or(filter) : query;
  }
  const [apps, leads] = await Promise.all([pageQuery('applicants', appCursor), pageQuery('leads', leadCursor)]);
  if (apps.data) apps.data = apps.data.slice(0, pageSize + 1);
  if (leads.data) leads.data = leads.data.slice(0, pageSize + 1);
  const hasMoreApps = (apps.data?.length || 0) > pageSize;
  const hasMoreLeads = (leads.data?.length || 0) > pageSize;
  if (apps.data) apps.data = apps.data.slice(0, pageSize);
  if (leads.data) leads.data = leads.data.slice(0, pageSize);
  function pageLink(kind, cursor) {
    const url=new URL(ownerPageLink(kind,cursor,appCursor?params.apps:null,leadCursor?params.leads:null),'https://links.invalid');url.searchParams.set('org',selectedOrgId);return url.pathname+url.search;
  }

  const notifications = apps.data?.length
    ? await client.from('application_notifications').select('applicant_id,status,attempts')
      .eq('organization_id', selectedOrgId)
      .in('applicant_id', apps.data.map((a) => a.id))
    : { data: [], error: null };
  const notificationByApplicant = new Map((notifications.data || []).map((n) => [n.applicant_id, n]));
  const quoteNotifications=leads.data?.length?await client.from('application_notifications').select('lead_id,status,attempts').eq('organization_id',selectedOrgId).in('lead_id',leads.data.map(l=>l.id)):{data:[]};
  const byLead=new Map((quoteNotifications.data||[]).map(n=>[n.lead_id,n]));
  const referrals = apps.data?.length
    ? await client.from('referral_attributions').select('application_id,employee_id,attributed_at')
      .eq('organization_id', selectedOrgId)
      .in('application_id', apps.data.map((a) => a.id))
    : { data: [], error: null };
  const referralByApplicant = new Map((referrals.data || []).map((r) => [r.application_id, r]));
  const onboarding = apps.data?.length
    ? await client.from('employee_onboarding').select('id,applicant_id,started_at')
      .eq('organization_id', selectedOrgId)
      .in('applicant_id', apps.data.map((a) => a.id))
    : { data: [], error: null };
  const onboardingByApplicant = new Map((onboarding.data || []).map((o) => [o.applicant_id, o]));
  const tasks = onboarding.data?.length
    ? await client.from('onboarding_tasks').select('onboarding_id,task_code,status')
      .eq('organization_id', selectedOrgId)
      .in('onboarding_id', onboarding.data.map((o) => o.id))
    : { data: [], error: null };

  return <div className="public-page"><PublicHeader showLanguageSwitch={false}/><main className="owner-main">
    <div className="owner-heading"><div>
      <div className="mini-label">OWNER WORKSPACE · DEVELOPMENT ACCESS</div>
      {orgs.length > 1 && <OrgSwitcher orgs={orgs} selectedId={selectedOrgId}/>}
      <h1>Intake inbox.</h1>
      {selectedOrg && orgs.length > 1 && <p className="public-intro">{`Business: ${selectedOrg.name}`}</p>}
      <p className="public-intro">Applications and quote requests are stored privately. These controls do not send texts.</p>
    </div><div className="owner-heading-actions"><Link className="btn dark" href="/owner/assistant">Bubbles dashboard</Link><Link className="btn light" href={`/owner/onboarding?org=${selectedOrgId}`}>Onboarding vault</Link><Link className="btn light" href={`/owner/audit?org=${selectedOrgId}`}>Audit log</Link><form action={signOut}><button className="btn light">Sign out</button></form></div></div>
    <div className="inline-notice">Email-link access is temporary and does not meet the passkey or approved-device requirements for launch.</div>
    <p>Last sign-in: {user.last_sign_in_at ? new Date(user.last_sign_in_at).toLocaleString('en-US',{timeZone:'America/Chicago'}) : '—'}</p>
    {process.env.HIRING_REVIEW_ENABLED==='true' && <Link href="/owner/hiring">Private hiring desk</Link>}
    <nav className="ops-nav" aria-label="Operations">{[['sites','Sites and shifts'],['scans','Scan board'],['onboarding','Onboarding'],['security','Authenticator']].map(([path,label])=><Link key={path} href={`/owner/${path}?org=${selectedOrgId}`}>{label}</Link>)}</nav>
    {params.error && <p className="form-error" role="alert">The update could not be saved. Please try again.</p>}
    {invalidCursor && <p className="form-error" role="alert">The page link was invalid; showing the latest records for that section.</p>}
    {(apps.error || leads.error) ? <div className="inline-notice">The inbox could not be loaded. Check the database setup and try again.</div> : <>
      <section className="owner-section"><h2>Applications <span>{apps.data.length} shown</span></h2>
        {apps.data.length === 0 ? <p className="muted">{appCursor ? 'No applications on this page.' : 'No applications yet.'}</p> : apps.data.map((a) => <article className="owner-record" key={a.id}>
          <div className="record-heading"><div><h3>{a.first_name}</h3><p>{a.area} · <a href={`tel:${a.phone.replace(/[^+\d]/g, '')}`}>{a.phone}</a></p></div><span className="tiny-badge orange">{statusLabel(a.status)}</span></div>
          <div className="record-info">
            <p><strong>Owner email:</strong> {notifications.error ? 'Delivery status unavailable' : notificationLabel(notificationByApplicant.get(a.id))}</p>
            <p><strong>Availability:</strong> {a.shifts.map((shift) => shiftLabel(shift)).join(', ')}</p>
            <p><strong>Transportation:</strong> {yesNo(a.transportation)} · <strong>Languages:</strong> {a.languages.map(languageLabel).join(', ')}</p>
            <p><strong>Employee invitation:</strong> {referrals.error ? 'Status unavailable' : referralByApplicant.has(a.id) ? `Attributed to employee ${referralByApplicant.get(a.id).employee_id}` : 'No verified invitation'}</p>
            <p><strong>Self-reported referral:</strong> {a.referrer || 'None provided'}</p>
            <p><strong>Professional cleaning experience:</strong> {experienceLabel(a.experience_level)}</p>
            <p><strong>Commercial:</strong> {experienceLabel(a.commercial_experience)} · <strong>Residential:</strong> {experienceLabel(a.residential_experience)} · <strong>Professional equipment:</strong> {experienceLabel(a.equipment_experience)} · <strong>Willing to train:</strong> {experienceLabel(a.training_willingness)}</p>
            <p><strong>Text consent:</strong> {yesNo(a.sms_consent)} {a.consented_at && <>· {new Date(a.consented_at).toLocaleDateString('en-US', { timeZone: 'America/Chicago' })}</>}</p>
          </div>
          <div className="record-actions">
            {!onboarding.error && a.status !== 'passed' && !onboardingByApplicant.has(a.id) && <Action org={selectedOrgId} type="application" id={a.id} field="status" value="hired">{a.status === 'hired' ? 'Start onboarding for previous hire' : 'Hire & start onboarding'}</Action>}
            {a.status === 'passed' && <Action org={selectedOrgId} type="application" id={a.id} field="status" value="new">Reopen application</Action>}
            {a.status !== 'hired' && ['passed', 'later', 'screening'].map((value) => <Action org={selectedOrgId} key={value} type="application" id={a.id} field="status" value={value}>{statusAction(value)}</Action>)}
          </div>
          {onboarding.error ? <p className="form-error">Onboarding status unavailable. Do not assume an employee record exists.</p> : onboardingByApplicant.has(a.id) ? <Onboarding org={selectedOrgId} record={onboardingByApplicant.get(a.id)} tasks={tasks.data} error={tasks.error}/> : a.status === 'hired' ? <p className="form-note">Previously marked hired; onboarding has not been started here.</p> : null}
          <div className="record-clearance"><span>Manual clearance:</span>{['school', 'hospital'].map((site) => <Action org={selectedOrgId} key={site} type="application" id={a.id} field={`${site}_cleared`} value={String(!a[`${site}_cleared`])}>{site === 'school' ? 'School' : 'Hospital'} · {a[`${site}_cleared`] ? 'Cleared' : 'Not cleared'}</Action>)}</div>
        </article>)}
        <Pagination current={!!appCursor} hasMore={hasMoreApps} next={hasMoreApps ? encodeCursor(apps.data.at(-1)) : null} kind="apps" pageLink={pageLink}/>
      </section>
      <section className="owner-section"><h2>Quote requests <span>{leads.data.length} shown</span></h2>
        {leads.data.length === 0 ? <p className="muted">{leadCursor ? 'No quote requests on this page.' : 'No quote requests yet.'}</p> : leads.data.map((lead) => <article className="owner-record" key={lead.id}>
          <div className="record-heading"><div><h3>{lead.contact_name}</h3><p>{buildingLabel(lead.building_type)} · {lead.size} · {frequencyLabel(lead.frequency)}</p></div><span className="tiny-badge orange">{leadStatus(lead.status)}</span></div>
          <div className="record-info"><p><a href={`mailto:${encodeURIComponent(lead.email)}`}>{lead.email}</a> · <a href={`tel:${lead.phone.replace(/[^+\d]/g, '')}`}>{lead.phone}</a></p></div>
          <p><strong>Owner email:</strong> {quoteNotifications.error ? 'Delivery status unavailable' : notificationLabel(byLead.get(lead.id))}</p>
          <div className="record-actions">{['contacted', 'closed', 'new'].map((value) => <Action org={selectedOrgId} key={value} type="lead" id={lead.id} field="status" value={value}>{`Mark ${value}`}</Action>)}</div>
        </article>)}
        <Pagination current={!!leadCursor} hasMore={hasMoreLeads} next={hasMoreLeads ? encodeCursor(leads.data.at(-1)) : null} kind="leads" pageLink={pageLink}/>
      </section>
    </>}</main></div>;
}

function yesNo(value) { return value ? 'Yes' : 'No'; }
function statusLabel(value) { return ({ new: 'New', hired: 'Hired', passed: 'Passed', later: 'Later', screening: 'Screening' })[value] ?? value; }
function statusAction(value) { return ({ passed: 'Pass', later: 'Later', screening: 'Mark screening' })[value] ?? value; }
function leadStatus(value) { return ({ new: 'New', contacted: 'Contacted', closed: 'Closed' })[value] ?? value; }
function notificationLabel(notification) {
  if (!notification) return 'No notification recorded';
  if (notification.status === 'sent') return 'Accepted by email provider';
  if (notification.status === 'failed') return 'Delivery failed — needs attention';
  if (notification.status === 'processing') return 'Sending';
  return notification.attempts ? 'Waiting to retry' : 'Queued';
}
function experienceLabel(value) {
  return ({ none: 'None', under_one: 'Less than one year', one_to_three: 'One to three years', over_three: 'More than three years', yes: 'Yes', no: 'No', unsure: 'Not sure' })[value] ?? 'Not provided';
}
function shiftLabel(value) { return ({ days: 'Days', nights: 'Nights', weekends: 'Weekends' })[value] ?? value; }
function languageLabel(value) { return ({ en: 'English', es: 'Spanish', English: 'English', Spanish: 'Spanish' })[value] ?? value; }
function buildingLabel(value) { return ({ school: 'School', clinic: 'Clinic', hospital: 'Hospital', office: 'Office', other: 'Other' })[value] ?? value; }
function frequencyLabel(value) { return ({ daily: 'Daily', weekly: 'Weekly', custom: 'Other schedule', unsure: 'Not sure yet' })[value] ?? value; }

function Pagination({ current, hasMore, next, kind, pageLink }) {
  if (!current && !hasMore) return null;
  const en = kind === 'apps' ? 'applications' : 'quotes';
  return <nav className="owner-pagination" aria-label={`${kind === 'apps' ? 'Application' : 'Quote request'} pages`}>
    {current && <Link href={pageLink(kind, null)} className="btn light small">{`Latest ${en}`}</Link>}
    {hasMore && next && <Link href={pageLink(kind, next)} className="btn light small">{`Older ${en}`}</Link>}
    {hasMore && !next && <p className="form-error">Unable to load the next page. Contact support.</p>}
  </nav>;
}

const onboardingTaskLabels = {
  review_documents: 'Review required employment documents',
  plan_training: 'Plan initial training',
  plan_first_shift: 'Plan first shift',
};
function Onboarding({ org, record, tasks, error }) {
  const rows = (tasks || []).filter((task) => task.onboarding_id === record.id);
  return <section className="onboarding-card" aria-label="Onboarding preparation">
    <h4>Onboarding preparation started</h4>
    <p>These are owner notes only. No employee account, welcome message, verified documents, actual training assignment or scheduled shift has been created.</p>
    {error || rows.length !== 3 ? <p className="form-error">Onboarding tasks are unavailable. Do not assume they are complete.</p> : <ul>{['review_documents', 'plan_training', 'plan_first_shift'].map((code) => {
      const task = rows.find((item) => item.task_code === code);
      return task ? <li key={code}><span>{onboardingTaskLabels[code]} · {task.status === 'recorded' ? 'Owner noted' : 'Not noted'}</span><Action org={org} type="onboarding" id={record.id} field={code} value={String(task.status !== 'recorded')}>{task.status === 'recorded' ? 'Undo note' : 'Mark noted'}</Action></li> : <li key={code}>Task unavailable</li>;
    })}</ul>}
  </section>;
}
