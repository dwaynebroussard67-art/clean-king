import test from 'node:test';
import assert from 'node:assert/strict';
import {as,setup,OWNER_A,OWNER_B,EMP_A,EMP_B1,EMP_B2,ORG_A,ORG_B,APP_A,APP_B} from '../scripts/fixtures/business-db.mjs';

test('owner A cannot read, update or audit across the franchise boundary', async () => {
  const db = await setup();
  try {
    // Seed one audit event in each franchise via the intake trigger (table owner).
    await db.exec('reset role');
    await db.query('update public.applicants set school_cleared = true where id = $1', [APP_A]);
    await db.query('update public.applicants set school_cleared = true where id = $1', [APP_B]);

    await as(db, 'authenticated', OWNER_A);
    const apps = (await db.query('select id from public.applicants')).rows;
    assert.deepEqual(apps.map((r) => r.id), [APP_A]);
    const leads = (await db.query('select contact_name from public.leads')).rows;
    assert.deepEqual(leads.map((r) => r.contact_name), ['A-contact']);
    // Cross-tenant write attempt: zero rows, no error oracle.
    const updated = (await db.query('update public.applicants set school_cleared = false where id = $1 returning id', [APP_B])).rows;
    assert.equal(updated.length, 0);
    const audit = (await db.query('select entity_id from public.audit_log')).rows;
    assert.ok(audit.length >= 1);
    assert.ok(audit.every((r) => r.entity_id === APP_A));

    await as(db, 'authenticated', OWNER_B);
    const appsB = (await db.query('select id from public.applicants')).rows;
    assert.deepEqual(appsB.map((r) => r.id), [APP_B]);
    const auditB = (await db.query('select entity_id from public.audit_log')).rows;
    assert.ok(auditB.every((r) => r.entity_id === APP_B));
  } finally {
    await db.close();
  }
});

test('referral invitations and attribution are franchise-scoped', async () => {
  const db = await setup();
  try {
    await as(db, 'service_role');
    await db.query('select public.create_employee_invitation($1,$2,$3) as result', [ORG_A, EMP_A, 'f'.repeat(64)]);
    await db.query('select public.create_employee_invitation($1,$2,$3) as result', [ORG_B, EMP_B1, 'a'.repeat(64)]);

    // Owners cannot read the raw invitation table at all (it is service-role only by design);
    // cross-tenant attribution visibility is proven through the attribution view instead.
    await as(db, 'authenticated', OWNER_A);
    await assert.rejects(db.query('select * from public.referral_invitations'), { code: '42501' });

    await as(db, 'service_role');
    const application = {
      request_id: '88888888-8888-4888-8888-888888888888',
      request_hash: 'e'.repeat(64),
      first_name: 'Referred', phone: '3375550111', area: 'A-town',
      shifts: ['nights'], transportation: true, languages: ['en'], referrer: null,
      sms_consent: false, sms_consent_version: 'v1', form_language: 'en', consented_at: null,
    };
    const submitted = (await db.query('select public.submit_referred_application($1::jsonb,$2,$3) as result', [JSON.stringify(application), 'f'.repeat(64), ORG_A])).rows[0].result;
    assert.equal(submitted, 'inserted');

    await as(db, 'authenticated', OWNER_A);
    const rowsA = (await db.query('select organization_id from public.referral_attributions')).rows;
    assert.deepEqual(rowsA.map((r) => r.organization_id), [ORG_A]);

    await as(db, 'authenticated', OWNER_B);
    await assert.rejects(db.query('select * from public.referral_invitations'), { code: '42501' });
    const rowsB = (await db.query('select organization_id from public.referral_attributions')).rows;
    assert.deepEqual(rowsB, []);
  } finally {
    await db.close();
  }
});

test('an owner of two franchises reads both; an owner of one sees neither other row', async () => {
  const db = await setup();
  try {
    // OWNER_A becomes a member of franchise B as well (multi-franchise owner).
    await db.exec('reset role');
    await db.query('insert into public.owner_memberships(user_id, organization_id) values ($1, $2)', [OWNER_A, ORG_B]);
    await as(db, 'authenticated', OWNER_A);
    const apps = (await db.query('select id from public.applicants order by id')).rows.map((r) => r.id);
    assert.deepEqual(apps.sort(), [APP_A, APP_B].sort());
    const leads = (await db.query('select organization_id from public.leads order by organization_id')).rows.map((r) => r.organization_id);
    assert.deepEqual(leads.sort(), [ORG_A, ORG_B].sort());
    // Emergency stop hides everything again, even for the multi-franchise owner.
    await db.exec("reset role; update public.owner_access_control set enabled = false where singleton");
    await as(db, 'authenticated', OWNER_A);
    assert.equal((await db.query('select public.owns_organization($1) as ok', [ORG_A])).rows[0].ok, false);
    assert.equal((await db.query('select public.owns_organization($1) as ok', [ORG_B])).rows[0].ok, false);
    assert.equal((await db.query('select * from public.applicants')).rows.length, 0);
    await db.exec('reset role; update public.owner_access_control set enabled = true where singleton');
  } finally {
    await db.close();
  }
});

test('employees see only their own membership row, never a colleague’s', async () => {
  const db = await setup();
  try {
    await as(db, 'authenticated', EMP_B1);
    const rows = (await db.query('select user_id from public.employee_memberships')).rows;
    assert.deepEqual(rows.map((r) => r.user_id), [EMP_B1]);
    assert.equal((await db.query('select count(*)::int as n from public.employee_memberships where user_id = $1', [EMP_B2])).rows[0].n, 0);
  } finally {
    await db.close();
  }
});

test('a suspended franchise locks its owner out on the next statement', async () => {
  const db = await setup();
  try {
    await db.exec(`reset role; update public.organizations set status = 'suspended' where id = '${ORG_A}'`);
    await as(db, 'authenticated', OWNER_A);
    assert.equal((await db.query('select public.is_business_owner() as ok')).rows[0].ok, false);
    assert.equal((await db.query('select * from public.applicants')).rows.length, 0);
    assert.equal((await db.query('select public.current_organization_id() as org')).rows[0].org, null);
    await as(db, 'authenticated', OWNER_B);
    assert.equal((await db.query('select public.is_business_owner() as ok')).rows[0].ok, true);
    assert.equal((await db.query('select * from public.applicants')).rows.length, 1);
  } finally {
    await db.close();
  }
});
