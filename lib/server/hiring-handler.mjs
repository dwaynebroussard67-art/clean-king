import { createHash } from 'node:crypto';
import { readIntake, verifyIntake, fail, reply } from './intake-request.mjs';

export function createHiringHandler({ getConfig, createAdmin, fetcher = fetch }) {
  return async function post(request) {
    const config = getConfig(request.headers.get('host'));
    if (!config) return fail(503, 'Applications are closed.');
    const input = await readIntake(request, config);
    if (input instanceof Response) return input;
    if (input.kind !== 'application' || (input.data.referralCode && !config.referrals) || input.data.referrer || input.data.smsConsent) {
      return fail(400, 'Please use the crew application form.');
    }
    const error = await verifyIntake(input, config, fetcher);
    if (error) return error;
    try {
      // Explicit projection: no tokens, client-supplied routing, third-party referrals or SMS consent in storage.
      const { firstName, phone, area, shifts, transportation, languages, experienceLevel, commercialExperience,
        residentialExperience, equipmentExperience, trainingWillingness } = input.data;
      const application = { firstName, phone, area, shifts, transportation, languages, experienceLevel,
        commercialExperience, residentialExperience, equipmentExperience, trainingWillingness };
      const codeHash = input.data.referralCode ? createHash('sha256').update(input.data.referralCode).digest('hex') : null;
      const digest = [input.formLanguage, application];
      if (codeHash) digest.push(codeHash);
      const hash = createHash('sha256').update(JSON.stringify(digest)).digest('hex');
      const result = await createAdmin(config)?.rpc(codeHash ? 'submit_referred_hiring_application' : 'submit_hiring_application', {
        ...(codeHash ? {p_code_hash:codeHash} : {}),
        p_origin: config.origin, p_request_id: input.requestId, p_hash: hash,
        p_language: input.formLanguage, p_application: application,
      });
      if (!result?.error) {
        if (['inserted', 'duplicate'].includes(result?.data)) return reply({ ok: true });
        if (result?.data === 'invalid_referral') return fail(422, 'Check the invitation or remove it to apply without one.');
        if (result?.data === 'conflict') return fail(409, 'This request conflicts with an earlier application.');
        if (result?.data === 'limited') return fail(429, 'Too many applications. Please try again later.');
      }
    } catch { /* Never log application contents or expose database/provider errors. */ }
    return fail(503, 'Applications are unavailable. Please try again later.');
  };
}
