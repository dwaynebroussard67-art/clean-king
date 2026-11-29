import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
// Real local SQL, roles, grants and handler. Only hosted Auth and Turnstile are simulated.
export const owner=randomUUID(), other=randomUUID(), org=randomUUID(), otherOrg=randomUUID(), factor=randomUUID(), session=randomUUID();
export const host='careers.example.test', origin=`https://${host}`, second='https://other.example.test';
export async function setup(db) {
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
  const root=new URL('../../supabase/migrations/',import.meta.url);
  for(const name of (await readdir(root)).filter(f=>f.endsWith('.sql')).sort()) await db.exec((await readFile(new URL(name,root),'utf8')).replace('create extension if not exists pgcrypto;',''));
  await db.query('insert into auth.users(id) values ($1),($2)',[owner,other]);
  await db.query("insert into public.organizations(id,name,slug,owner_id,origin) values ($1,'Example','example',$2,$3),($4,'Other','other',$5,$6)",[org,owner,origin,otherOrg,other,second]);
  await db.query('insert into lcj_hiring.sites(organization_id,reviewer_id) values ($1,$2),($3,$4)',[org,owner,otherOrg,other]);
  await db.query("insert into auth.mfa_factors values ($1,$2,'webauthn','verified')",[factor,owner]);
  await db.query("insert into auth.sessions values ($1,$2,'aal2',$3,null)",[session,owner,factor]);
  await db.query("insert into auth.mfa_amr_claims values ($1,'mfa/webauthn',now())",[session]);
}
export async function as(db, role, sub=null, aal='aal2', id=session) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub,aal,session_id:id})]);
  await db.exec(`set role ${role}`);
}
