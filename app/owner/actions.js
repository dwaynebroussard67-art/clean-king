'use server';
import { ownerAccess } from '../../lib/server/access';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { sessionClient } from '../../lib/server/supabase';

export async function signOut() {
  const client = await sessionClient({ bootstrap: true });
  try {
    await client?.auth.signOut({ scope: 'local' });
  } catch {
    /* Still clear local credentials if Auth is offline. */
  } finally {
    const jar = await cookies();
    for (const { name } of jar.getAll())
      if (name.startsWith('sb-') || ['lcj_session', 'lcj_scan', 'lcj_device'].includes(name))
        jar.delete(name);
  }
  redirect('/owner/login');
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export async function updateIntake(form) {
  const org = form.get('org');
  if (!uuid.test(org)) return;
  const ctx = await ownerAccess(org);
  if (!ctx) redirect('/owner/login');
  const client = ctx.client;
  const type = String(form.get('type')),
    id = String(form.get('id')),
    field = String(form.get('field')),
    value = String(form.get('value'));
  if (!uuid.test(id)) return;

  // Multi-franchise: every update is scoped to the record's organization_id.
  // The RLS policies already enforce this; we add the filter for clarity and
  // to prevent accidental cross-org updates if RLS is ever bypassed.
  const table = { application: 'applicants', onboarding: 'employee_onboarding', lead: 'leads' }[type];
  if (
    !table ||
    !(await client.from(table).select('id').eq('organization_id', org).eq('id', id).maybeSingle()).data
  )
    return;
  let error;
  if (type === 'application' && field === 'status' && value === 'hired') {
    const result = await client.rpc('start_employee_onboarding', { p_applicant_id: id });
    if (result.error || !['created', 'existing'].includes(result.data?.[0]?.result)) error = true;
  } else if (
    type === 'application' &&
    field === 'status' &&
    ['new', 'later', 'screening', 'passed'].includes(value)
  ) {
    const result = await client.rpc('set_applicant_status', { p_id: id, p_status: value });
    if (result.error || result.data !== true) error = true;
  } else if (
    type === 'onboarding' &&
    ['review_documents', 'plan_training', 'plan_first_shift'].includes(field) &&
    ['true', 'false'].includes(value)
  ) {
    const result = await client.rpc('record_onboarding_task', {
      p_onboarding_id: id,
      p_task: field,
      p_recorded: value === 'true',
    });
    if (result.error || result.data !== true) error = true;
  } else if (
    type === 'application' &&
    ['school_cleared', 'hospital_cleared'].includes(field) &&
    ['true', 'false'].includes(value)
  ) {
    const result = await client
      .from('applicants')
      .update({ [field]: value === 'true' })
      .eq('id', id)
      .eq('organization_id', org)
      .select('id');
    if (result.error || result.data?.length !== 1) error = true;
  } else if (type === 'lead' && field === 'status' && ['new', 'contacted', 'closed'].includes(value)) {
    const result = await client
      .from('leads')
      .update({ status: value })
      .eq('id', id)
      .eq('organization_id', org)
      .select('id');
    if (result.error || result.data?.length !== 1) error = true;
  } else return;
  if (error) redirect('/owner?error=update&org=' + org);
  revalidatePath('/owner');
}
