import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const OWNER_A = '11111111-1111-4111-8111-111111111111';
const OWNER_B = '22222222-2222-4222-8222-222222222222';
const EMP_A = '33333333-3333-4333-8333-333333333333';
const EMP_B1 = '44444444-4444-4444-8444-444444444444';
const EMP_B2 = '55555555-5555-4555-8555-555555555555';
const ORG_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ORG_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const APP_A = '66666666-6666-4666-8666-666666666666';
const APP_B = '77777777-7777-4777-8777-777777777777';

async function setup() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
  const folder = new URL('../../supabase/migrations/', import.meta.url);
  for (const file of (await readdir(folder)).filter((name) => name.endsWith('.sql')).sort()) {
    await db.exec(
      (await readFile(new URL(file, folder), 'utf8')).replace('create extension if not exists pgcrypto;', ''),
    );
  }
  await db.query('insert into auth.users(id) values ($1),($2),($3),($4),($5)', [
    OWNER_A,
    OWNER_B,
    EMP_A,
    EMP_B1,
    EMP_B2,
  ]);
  await db.query(`insert into public.organizations(id,name,slug,owner_id,origin,status) values
    ('${ORG_A}','Franchise A','franchise-a','${OWNER_A}','https://a.example.test','active'),
    ('${ORG_B}','Franchise B','franchise-b','${OWNER_B}','https://b.example.test','active');`);
  await db.query('insert into public.owner_memberships(user_id, organization_id) values ($1,$3),($2,$4)', [
    OWNER_A,
    OWNER_B,
    ORG_A,
    ORG_B,
  ]);
  await db.query(
    'insert into public.employee_memberships(user_id, organization_id) values ($1,$4),($2,$5),($3,$5)',
    [EMP_A, EMP_B1, EMP_B2, ORG_A, ORG_B],
  );
  // One applicant and one lead per franchise, seeded as the service role.
  await db.query(`insert into public.applicants(id,request_id,request_hash,organization_id,first_name,phone,area,shifts,transportation,languages,sms_consent,sms_consent_version,form_language)
    values ('${APP_A}','${APP_A}',repeat('a',64),'${ORG_A}','Alpha','3375550100','A-town',array['nights'],true,array['en'],false,'v1','en'),
           ('${APP_B}','${APP_B}',repeat('b',64),'${ORG_B}','Beta','3375550101','B-town',array['days'],true,array['en'],false,'v1','en');`);
  await db.query(`insert into public.leads(request_id,request_hash,organization_id,building_type,size,frequency,contact_name,phone,email)
    values ('${APP_A}',repeat('c',64),'${ORG_A}','office','unsure','weekly','A-contact','3375550102','a@example.com'),
           ('${APP_B}',repeat('d',64),'${ORG_B}','hospital','unsure','custom','B-contact','3375550103','b@example.com');`);
  return db;
}

async function as(db, role, id = '') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
  await db.exec(`set role ${role}`);
}

export { as, setup, OWNER_A, OWNER_B, EMP_A, EMP_B1, EMP_B2, ORG_A, ORG_B, APP_A, APP_B };
