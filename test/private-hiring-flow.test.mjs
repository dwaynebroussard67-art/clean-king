import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { createHiringHandler } from '../lib/server/hiring-handler.mjs';

import {owner,other,org,otherOrg,factor,session,host,origin,second,setup,as} from '../scripts/fixtures/private-site-db.mjs';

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

test('Andy employee-only invitations: optional, single-use, tenant-bound and credited with the successful application',async()=>{
  const db=new PGlite();try{
    await setup(db);const employee=randomUUID(),stranger=randomUUID();
    await db.query('insert into auth.users(id) values($1),($2)',[employee,stranger]);
    await db.query('insert into public.employee_memberships(user_id,organization_id) values($1,$3),($2,$4)',[employee,stranger,org,otherOrg]);
    await db.query('update lcj_hiring.sites set approved_factor_id=$1,approved_at=now(),applications_open=true where organization_id=$2',[factor,org]);
    const q=async(sql,args)=>Object.values((await db.query(sql,args)).rows[0]||{})[0];
    const issue=hash=>q('select public.hiring_employee_invite($1,$2)',[origin,hash]);
    const list=()=>q('select public.hiring_my_invitations($1)',[origin]);
    const hash='b'.repeat(64),reqId=randomUUID(),app={firstName:'Test',area:'Town',phone:'2255550101',shifts:['days'],languages:['en'],transportation:'yes'};
    const submit=(id,codeHash,digest='d'.repeat(64),object=app)=>q('select public.submit_referred_hiring_application($1,$2,$3,$4,$5,$6)',[origin,id,digest,'en',object,codeHash]);
    await as(db,'authenticated',employee);assert.equal(await issue(hash),null);assert.equal(await list(),null);
    await db.exec('reset role');await db.query('update lcj_hiring.sites set referrals_open=true where organization_id=$1',[org]);
    await as(db,'authenticated',stranger);assert.equal(await issue(hash),null);await as(db,'anon');await assert.rejects(issue(hash),/permission denied/);
    await as(db,'authenticated',employee);const first=await issue(hash);assert.ok(first.id);assert.equal((await list()).length,1);await assert.rejects(submit(reqId,hash),/permission denied/);await assert.rejects(db.query('select * from lcj_hiring.applications'),/permission denied/);
    await as(db,'authenticated',stranger);assert.equal(await q('select public.hiring_revoke_invite($1)',[first.id]),false);
    await as(db,'service_role');assert.equal(await submit(reqId,'a'.repeat(64)),'invalid_referral');assert.equal(await submit(reqId,hash,'d'.repeat(64),{...app,phone:'short'}),'invalid');assert.equal(await submit(reqId,hash),'inserted');assert.equal(await submit(reqId,hash),'duplicate');assert.equal(await submit(reqId,hash,'e'.repeat(64)),'conflict');assert.equal(await submit(randomUUID(),hash),'invalid_referral');
    await as(db,'authenticated',owner);const row=(await db.query('select * from public.read_hiring_applications($1)',[origin])).rows[0];assert.equal(row.details.referringEmployee,employee);assert.ok(!JSON.stringify(row).includes(hash));
    await as(db,'authenticated',employee);assert.deepEqual(await list(),[]);const code2='2'.repeat(64),otherInvite=await issue(code2);assert.equal(await q('select public.hiring_revoke_invite($1)',[otherInvite.id]),true);await as(db,'service_role');assert.equal(await submit(randomUUID(),code2),'invalid_referral');
    await as(db,'authenticated',employee);const code3='3'.repeat(64);await issue(code3);
    for(let n=4;n<=10;n++)assert.ok(await issue(n.toString(16).repeat(64)));assert.equal(await issue('c'.repeat(64)),null);
    for(const change of ["update lcj_hiring.invitations set expires_at=now()",'update public.employee_memberships set active=false','update lcj_hiring.sites set referrals_open=false']){
      await db.exec('reset role; begin; '+change);await as(db,'service_role');assert.equal(await submit(randomUUID(),code3),'invalid_referral');await db.exec('rollback');}
    await as(db,'service_role');assert.equal(await q('select public.submit_hiring_application($1,$2,$3,$4,$5)',[origin,randomUUID(),'e'.repeat(64),'en',app]),'inserted');
    await db.exec('reset role');assert.equal(await q('select count(*)::int from lcj_hiring.applications'),2);assert.equal(await q('select count(*)::int from public.applicants'),0);
  }finally{await db.close();}
});
