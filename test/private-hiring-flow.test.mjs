import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { createHiringHandler } from '../lib/server/hiring-handler.mjs';

// Real local SQL, roles, grants and handler. Only hosted Auth and Turnstile are simulated.
const owner=randomUUID(), other=randomUUID(), org=randomUUID(), otherOrg=randomUUID(), factor=randomUUID(), session=randomUUID();
const host='careers.example.test', origin=`https://${host}`, second='https://other.example.test';
async function setup(db) {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges grant execute on functions to anon, authenticated, service_role;
    create schema auth;
    create table auth.users(id uuid primary key, email_confirmed_at timestamptz default now(), deleted_at timestamptz, banned_until timestamptz);
    create table auth.mfa_factors(id uuid primary key, user_id uuid, factor_type text, status text);
    create table auth.sessions(id uuid primary key, user_id uuid, aal text, factor_id uuid, not_after timestamptz);
    create table auth.mfa_amr_claims(session_id uuid, authentication_method text, updated_at timestamptz);
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    grant usage on schema auth to anon, authenticated;`);
  const root=new URL('../supabase/migrations/',import.meta.url);
  for(const name of (await readdir(root)).filter(f=>f.endsWith('.sql')).sort()) await db.exec((await readFile(new URL(name,root),'utf8')).replace('create extension if not exists pgcrypto;',''));
  await db.query('insert into auth.users(id) values ($1),($2)',[owner,other]);
  await db.query("insert into public.organizations(id,name,slug,owner_id,origin) values ($1,'Example','example',$2,$3),($4,'Other','other',$5,$6)",[org,owner,origin,otherOrg,other,second]);
  await db.query('insert into lcj_hiring.sites(organization_id,reviewer_id) values ($1,$2),($3,$4)',[org,owner,otherOrg,other]);
  await db.query("insert into auth.mfa_factors values ($1,$2,'webauthn','verified')",[factor,owner]);
  await db.query("insert into auth.sessions values ($1,$2,'aal2',$3,null)",[session,owner,factor]);
  await db.query("insert into auth.mfa_amr_claims values ($1,'mfa/webauthn',now())",[session]);
}
async function as(db, role, sub=null, aal='aal2', id=session) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub,aal,session_id:id})]);
  await db.exec(`set role ${role}`);
}

test('verified bilingual HTTP submission → durable private inbox; no other workflow or recipient', async () => {
  const db=new PGlite();
  try {
    await setup(db);
    const opened = async (url=origin) => (await db.query('select public.hiring_is_open($1) as ok',[url])).rows[0].ok;
    const access = async (url=origin) => (await db.query('select public.hiring_reviewer_access($1) as a',[url])).rows[0].a;
    const inbox = async (url=origin) => (await db.query('select * from public.read_hiring_applications($1)',[url])).rows;
    const handler=createHiringHandler({getConfig:h=>h===host?{origin,hostname:host,secret:'fixture'}:null,
      fetcher:async()=>Response.json({success:true,hostname:host,action:'application'}),
      createAdmin:()=>({rpc:async(name,p)=>{assert.equal(name,'submit_hiring_application');const result=await db.query('select public.submit_hiring_application($1,$2,$3,$4,$5) as r',
        [p.p_origin,p.p_request_id,p.p_hash,p.p_language,JSON.stringify(p.p_application)]);return {data:result.rows[0].r};}})});
    const submit=async (requestId,formLanguage='en',fields={})=>handler(new Request(origin+'/api/hiring/apply',{method:'POST',headers:{host,origin,'content-type':'application/json'},
      body:JSON.stringify({requestId,token:'fixture',kind:'application',formLanguage,data:{firstName:'Example',phone:'2255550100',area:'Example town',shifts:['nights'],transportation:'yes',languages:['en','es'],smsConsent:false,equipmentExperience:'yes',...fields}})}));

    const key=randomUUID();
    await as(db,'service_role'); assert.equal(await opened(),false); assert.equal((await submit(key)).status,503);
    await as(db,'authenticated',owner,'aal1'); assert.equal((await access()).step,'enroll'); await assert.rejects(inbox(),/Hiring access/);
    await db.exec('reset role');
    await db.query('update lcj_hiring.sites set approved_factor_id=$1,approved_at=now(),applications_open=true where organization_id=$2',[factor,org]);
    await as(db,'service_role'); assert.equal(await opened(),true); assert.equal(await opened(second),false);
    assert.equal((await submit(key)).status,200); assert.equal((await submit(key)).status,200);
    assert.equal((await submit(key,'en',{firstName:'Changed'})).status,409);
    assert.equal((await submit(randomUUID(),'es')).status,200); assert.equal((await submit(randomUUID())).status,200);
    assert.equal((await submit(randomUUID(),'es',{phone:'(225) 555-0100'})).status,429);
    await assert.rejects(inbox(),/permission denied/); await assert.rejects(db.query('select * from lcj_hiring.applications'),/permission denied/);
    await as(db,'anon'); await assert.rejects(inbox(),/permission denied/); await assert.rejects(opened(),/permission denied/);
    await assert.rejects(db.query("select public.submit_hiring_application($1,$2,$3,'en','{}')",[origin,key,'a'.repeat(64)]),/permission denied/);
    await as(db,'authenticated',other); assert.equal((await access()).step,'denied'); await assert.rejects(inbox(),/Hiring access/);
    await as(db,'authenticated',owner,'aal1'); assert.equal((await access()).step,'verify'); await assert.rejects(inbox(),/Hiring access/);
    await as(db,'authenticated',owner,'aal2',randomUUID()); await assert.rejects(inbox(),/Hiring access/);
    await as(db,'authenticated',owner); const rows=await inbox(); assert.equal(rows.length,3); assert.equal((await access()).step,'ready');
    assert.ok(rows.some(r=>r.form_language==='es' && r.details.equipmentExperience==='yes')); assert.equal(rows[0].details.firstName,'Example');
    assert.equal((await db.query('select * from public.read_hiring_applications($1,$2,$3)',[origin,rows[0].created_at,rows[0].id])).rows.length,2);
    await assert.rejects(inbox(second),/Hiring access/); await assert.rejects(opened(),/permission denied/);
    await assert.rejects(db.query('select * from lcj_hiring.sites'),/permission denied/);
    await db.exec('reset role');
    for(const table of ['applicants','leads','application_notifications','employee_memberships','employee_onboarding','owner_memberships']) assert.equal((await db.query(`select count(*)::int as n from public.${table}`)).rows[0].n,0);
    assert.equal((await db.query('select count(*)::int as n from auth.users')).rows[0].n,2);
    // Pausing collection keeps existing records reviewable. Revoking a device or emergency stopping does not.
    await db.query('update lcj_hiring.sites set applications_open=false where organization_id=$1',[org]);
    await as(db,'service_role'); assert.equal(await opened(),false);
    await as(db,'authenticated',owner); assert.equal((await inbox()).length,3);
    await db.exec('reset role; update auth.mfa_amr_claims set updated_at=now()-interval \'9 hours\'');
    await as(db,'authenticated',owner); await assert.rejects(inbox(),/Hiring access/);
    await db.exec("reset role; update auth.mfa_amr_claims set updated_at=now(); update auth.sessions set factor_id=gen_random_uuid()");
    await as(db,'authenticated',owner); await assert.rejects(inbox(),/Hiring access/);
    await db.exec('reset role; update public.owner_access_control set enabled=false');
    await as(db,'authenticated',owner); assert.equal((await access()).step,'denied');
  } finally { await db.close(); }
});

test('readiness rejects wrong, expired, ambiguous, inactive or unreviewable bindings; site-wide admission cap', async () => {
  const db=new PGlite();
  try {
    await setup(db);
    await db.query('update lcj_hiring.sites set approved_factor_id=$1,approved_at=now(),applications_open=true where organization_id=$2',[factor,org]);
    for(const [sql,args] of [
      ["update lcj_hiring.sites set approved_at=now()-interval '91 days' where organization_id=$1",[org]],
      ['update lcj_hiring.sites set reviewer_id=$1',[other]], ["update auth.mfa_factors set factor_type='totp'",[]],
      ["update auth.users set banned_until=now()+interval '1 day'",[]], ["update auth.mfa_factors set status='unverified'",[]],
      ['update public.organizations set origin=$1 where id=$2',[origin,otherOrg]], ["update public.organizations set status='suspended'",[]],
      ['update public.owner_access_control set enabled=false',[]], ['insert into public.owner_memberships(user_id,organization_id,active) values ($1,$2,false)',[owner,org]],
      ['update lcj_hiring.sites set active=false',[]]]) {
      await db.exec('begin'); await db.query(sql,args); await db.exec('set local role service_role');
      assert.equal((await db.query('select public.hiring_is_open($1) as ok',[origin])).rows[0].ok,false,sql); await db.exec('rollback');
    }
    const minimal={firstName:'Synthetic',phone:'2255550101',area:'Example',shifts:['days'],transportation:'yes',languages:['es']};
    await db.query("insert into lcj_hiring.applications(organization_id,request_hash,request_id,form_language,details) select $1,repeat('a',64),gen_random_uuid(),'es',$2::jsonb from generate_series(1,60)",[org,JSON.stringify(minimal)]);
    await as(db,'service_role'); const args=[origin,randomUUID(),'c'.repeat(64),'en',JSON.stringify({...minimal,phone:'2255550199'})];
    assert.equal((await db.query('select public.submit_hiring_application($1,$2,$3,$4,$5) as r',args)).rows[0].r,'limited');
  } finally { await db.close(); }
});
