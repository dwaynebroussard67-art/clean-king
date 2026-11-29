import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, as, ORG_A, ORG_B, OWNER_A, APP_A } from '../scripts/fixtures/business-db.mjs';
test('org-bound application and quote outboxes are atomic, private, leased and safely retried', async () => {
  const db = await setup();
  try {
    const q = async (sql, args = []) => (await db.query(sql, args)).rows;
    const claim = (org) => q('select * from public.claim_application_notification($1)', [org]);
    const finish = async (org, job, ok) =>
      (
        await q('select public.finish_application_notification($1,$2,$3,$4) ok', [
          org,
          job.notification_id,
          job.claim_token,
          ok,
        ])
      )[0].ok;
    const health = async (org) =>
      (await q('select * from public.application_notification_health($1)', [org]))[0];
    const jobs = await q('select * from public.application_notifications where organization_id=$1', [ORG_A]);
    assert.equal(jobs.length, 2);
    assert.equal(jobs.filter((j) => j.lead_id && !j.applicant_id && j.status === 'pending').length, 1);
    await assert.rejects(
      q('update public.application_notifications set lead_id=null where lead_id is not null'),
      { code: '23514' },
    );
    await assert.rejects(
      q('update public.application_notifications set applicant_id=$1 where lead_id is not null', [APP_A]),
    );
    await db.exec('begin');
    await q(
      "insert into public.leads(organization_id,request_id,request_hash,building_type,size,frequency,contact_name,phone,email) values($1,gen_random_uuid(),repeat('a',64),'office','unsure','weekly','Rollback','2255550100','test@example.test')",
      [ORG_A],
    );
    assert.equal((await q('select id from public.application_notifications')).length, 5);
    await db.exec('rollback');
    for (const role of ['anon', 'authenticated']) {
      await as(db, role, OWNER_A);
      await assert.rejects(claim(ORG_A), { code: '42501' });
      await assert.rejects(health(ORG_A), { code: '42501' });
    }
    assert.equal((await q('select id,status from public.application_notifications')).length, 2);
    await assert.rejects(q('select lease_token from public.application_notifications'), { code: '42501' });
    await as(db, 'service_role');
    const leased = [...(await claim(ORG_A)), ...(await claim(ORG_A))];
    assert.deepEqual(leased.map((j) => j.kind).sort(), ['application', 'quote']);
    assert.equal(leased.find((j) => j.kind === 'quote').email, 'a@example.com');
    assert.equal(leased.find((j) => j.kind === 'application').first_name, 'Alpha');
    assert.deepEqual(await claim(ORG_A), []);
    for (const j of leased) {
      assert.equal(j.organization_id, ORG_A);
      assert.equal(await finish(ORG_B, j, true), false);
      assert.equal(await finish(ORG_A, j, j.kind === 'quote'), true);
    }
    const app = leased.find((j) => j.kind === 'application');
    assert.deepEqual(await claim(ORG_A), [], 'backoff; never takes B');
    await db.exec('reset role');
    await q(
      "update public.application_notifications set available_at=now()-interval '1 second',attempts=7 where id=$1",
      [app.notification_id],
    );
    await as(db, 'service_role');
    const [retry] = await claim(ORG_A);
    assert.notEqual(app.claim_token, retry.claim_token);
    assert.equal(await finish(ORG_A, app, true), false);
    assert.equal(await finish(ORG_A, retry, false), true);
    assert.deepEqual(await health(ORG_A), { failed_count: 1, overdue_count: 0 });
    assert.equal((await health(ORG_B)).failed_count, 0);
    const [crashed] = await claim(ORG_B);
    await db.exec('reset role');
    await q(
      "update public.application_notifications set locked_at=now()-interval '3 minutes',attempts=8 where id=$1",
      [crashed.notification_id],
    );
    await as(db, 'service_role');
    assert.equal(await finish(ORG_B, crashed, true), false);
    await claim(ORG_A);
    assert.equal((await health(ORG_B)).overdue_count, 1);
    const [other] = await claim(ORG_B);
    assert.equal(await finish(ORG_B, other, true), true);
    assert.equal((await health(ORG_B)).failed_count, 1);
  } finally {
    await db.close();
  }
});
