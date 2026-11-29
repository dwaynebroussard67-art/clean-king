import { createHash } from 'node:crypto';
import { tooMany } from './rate-limit.mjs';
import { toRow } from '../intake.mjs';

import { readIntake, verifyIntake, fail, reply } from './intake-request.mjs';

// Dependencies are injected so HTTP failure paths can be tested without live services.
export function createIntakeHandler({ getConfig, referralsEnabled, createAdmin, after, processNotifications, organizationByOrigin, allowApplication = () => true, allowRequest, fetcher = fetch }) {
  return async function handleIntake(request) {
    const config = getConfig();
    if (!config) return fail(503, 'Intake is not configured.');
    const input = await readIntake(request, config);
    if (input instanceof Response) return input;
    if (input.kind==='application' && !allowApplication()) return fail(503,'Applications unavailable.');
    if (!await allowRequest(request,input.kind)) return tooMany();
    if (input.kind === 'application' && input.data.referralCode && !referralsEnabled()) return fail(503, 'Referral invitations are not available.');

    // Multi-franchise: resolve the organization for this origin so every
    // applicant/lead is scoped to the correct franchise from the start.
    let organization;
    try { organization = await organizationByOrigin(config.origin); } catch { /* fail closed */ }
    if (!organization?.id) {
      return fail(503, 'Intake is not configured.');
    }
    try {
      const verificationError = await verifyIntake(input, config, fetcher);
      if (verificationError) return verificationError;
      const client = createAdmin();
      if (!client) return fail(503, 'Intake is not configured.');
      const table = input.kind === 'application' ? 'applicants' : 'leads';
      const requestHash = createHash('sha256').update(JSON.stringify({ kind: input.kind, formLanguage: input.formLanguage, data: input.data })).digest('hex');
      const row = { ...toRow(input), request_hash: requestHash };
      if (organization) row.organization_id = organization.id;
      let error;
      if (input.kind === 'application' && input.data.referralCode) {
        const codeHash = createHash('sha256').update(input.data.referralCode).digest('hex');
        const rpc = await client.rpc('submit_referred_application', {
          p_row: row, p_code_hash: codeHash,
          p_organization_id: organization ? organization.id : null,
        });
        if (rpc.error) return fail(503, 'Could not save your request. Please try again.');
        if (rpc.data === 'invalid') return fail(422, 'Invitation is invalid, expired or already used.');
        if (rpc.data === 'conflict') return fail(409, 'This submission conflicts with an earlier request. Please reload the form.');
        if (!['inserted', 'duplicate'].includes(rpc.data)) return fail(503, 'Could not save your request. Please try again.');
      } else {
        ({ error } = await client.from(table).insert(row));
      }
      if (error?.code === '23505') {
        const { data: existing, error: lookupError } = await client.from(table).select('request_hash').eq('request_id', input.requestId).eq('organization_id',organization.id).maybeSingle();
        if (lookupError || !existing || existing.request_hash !== requestHash) return fail(409, 'This submission conflicts with an earlier request. Please reload the form.');
      } else if (error) return fail(503, 'Could not save your request. Please try again.');
      // Both intake triggers commit with their record. Cron recovers a failed after() run.
      try { after(async () => { try { await processNotifications(1); } catch { /* retry via scheduler */ } }); }
      catch { /* same durable job */ }
      return reply({ ok: true });
    } catch { return fail(503, 'Could not save your request. Please try again.'); }
  };
}
