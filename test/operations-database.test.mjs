import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup, as, OWNER_A, ORG_A, ORG_B, EMP_A, APP_A, APP_B } from '../scripts/fixtures/business-db.mjs';
test('fixed windows persist across callers, bound count and expire; no table grants or user RPCs', async () => {
  const db = await setup();
  try {
    const hit = async (key) =>
      (await db.query('select public.rate_limit_hit($1,2,86400) as ok', [key])).rows[0].ok;
    for (const r of ['anon', 'authenticated', 'service_role']) {
      await as(db, r);
      await assert.rejects(db.query('select * from public.rate_limits'), { code: '42501' });
      if (r !== 'service_role') {
        await assert.rejects(hit('a'.repeat(64)), { code: '42501' });
        await assert.rejects(db.query('select public.clean_rate_limits()'), { code: '42501' });
      }
    }
    assert.deepEqual(await Promise.all(Array.from({ length: 5 }, () => hit('a'.repeat(64)))), [
      true,
      true,
      false,
      false,
      false,
    ]);
    assert.equal(await hit('b'.repeat(64)), true);
    assert.equal(await hit('bad'), false);
    await db.exec(
      "reset role; update public.rate_limits set window_start=now()-interval '3 days' where key=repeat('a',64)",
    );
    await as(db, 'service_role');
    assert.equal(await hit('a'.repeat(64)), true);
    await db.exec('select public.clean_rate_limits();reset role');
    assert.deepEqual((await db.query('select count from public.rate_limits order by key')).rows, [
      { count: 1 },
      { count: 1 },
    ]);
  } finally {
    await db.close();
  }
});
test('retention clears dependent jobs and restrictive referral FKs, never linked, held, recent or other-tenant records', async () => {
  const db = await setup();
  try {
    const query = async (sql, args = []) => (await db.query(sql, args)).rows;
    const app = async (status, hold = false) =>
      (
        await query(
          "insert into public.applicants(organization_id,request_id,request_hash,first_name,phone,area,shifts,languages,transportation,sms_consent,sms_consent_version,form_language,status,retention_hold,created_at) values($1,gen_random_uuid(),repeat('b',64),'Test','2255550100','Town','{nights}','{en}',true,false,'v1','en',$2,$3,now()-interval '13 months') returning id",
          [ORG_A, status, hold],
        )
      )[0].id;
    const hired = await app('hired'),
      linked = await app('later'),
      held = await app('passed', true);
    await query(
      'insert into public.employee_onboarding(applicant_id,organization_id,started_by) values($1,$2,$3)',
      [linked, ORG_A, OWNER_A],
    );
    await query("update public.applicants set created_at=now()-interval '13 months' where id in ($1,$2)", [
      APP_A,
      APP_B,
    ]);
    await db.exec("update public.leads set created_at=now()-interval '13 months'");
    await query(
      "insert into public.leads(organization_id,request_id,request_hash,building_type,size,frequency,contact_name,phone,email) values($1,gen_random_uuid(),repeat('b',64),'office','unsure','weekly','Current','2255550100','a@example.test')",
      [ORG_A],
    );
    const invite = (
      await query(
        "insert into public.referral_invitations(organization_id,employee_id,code_hash,expires_at) values($1,$2,repeat('a',64),now()+interval '1 day') returning id",
        [ORG_A, EMP_A],
      )
    )[0].id;
    await query(
      'insert into public.referral_attributions(application_id,invitation_id,employee_id,organization_id) values($1,$2,$3,$4)',
      [APP_A, invite, EMP_A, ORG_A],
    );
    const details = JSON.stringify({
      firstName: 'Test',
      phone: '2255550100',
      area: 'Town',
      shifts: ['days'],
      transportation: 'yes',
      languages: ['en'],
    });
    for (const h of [true, false])
      await query(
        "insert into lcj_hiring.applications(organization_id,request_id,request_hash,details,form_language,retention_hold,created_at) values($1,$2,repeat('c',64),$3,'en',$4,now()-interval '13 months')",
        [ORG_A, randomUUID(), details, h],
      );
    const purge = () => query('select * from public.purge_expired_intake($1)', [ORG_A]);
    for (const role of ['anon', 'authenticated']) {
      await as(db, role, OWNER_A);
      await assert.rejects(purge(), { code: '42501' });
    }
    await as(db, 'service_role');
    assert.deepEqual(await purge(), [{ applications: 1, leads: 1, private_applications: 1 }]);
    assert.deepEqual(await purge(), [{ applications: 0, leads: 0, private_applications: 0 }]);
    await db.exec('reset role');
    assert.deepEqual(
      (await query('select id from public.applicants')).map((r) => r.id).sort(),
      [APP_B, hired, linked, held].sort(),
    );
    assert.equal((await query('select id from public.leads')).length, 2);
    assert.equal(
      (await query('select id from public.application_notifications where applicant_id=$1', [APP_A])).length,
      0,
    );
    assert.deepEqual(await query('select * from public.referral_attributions'), []);
    assert.equal((await query('select retention_hold from lcj_hiring.applications'))[0].retention_hold, true);
  } finally {
    await db.close();
  }
});
