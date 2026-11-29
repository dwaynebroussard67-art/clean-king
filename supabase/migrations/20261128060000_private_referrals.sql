-- Andy's hiring project only. The code hash and credit stay here; never bridge two projects on submit.
alter table lcj_hiring.sites add column referrals_open boolean not null default false;
create function lcj_hiring.referrals_site(p_origin text) returns uuid language sql stable security definer set search_path='' as $$
 select h.organization_id from lcj_hiring.sites h where h.organization_id=lcj_hiring.open_site(p_origin) and h.referrals_open;
$$;
revoke all on function lcj_hiring.referrals_site(text) from public,anon,authenticated,service_role;
create function public.hiring_referrals_open(p_origin text) returns boolean language sql stable security definer set search_path='' as $$ select lcj_hiring.referrals_site(p_origin) is not null; $$;
revoke all on function public.hiring_referrals_open(text) from public,anon,authenticated,service_role;
grant execute on function public.hiring_referrals_open(text) to service_role;

create table lcj_hiring.invitations (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations,
 employee_id uuid not null references auth.users, code_hash text not null unique check(code_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '7 days',
 revoked_at timestamptz, used_at timestamptz
);
create index hiring_invite_issuer on lcj_hiring.invitations(organization_id,employee_id,created_at);
alter table lcj_hiring.invitations enable row level security;
revoke all on lcj_hiring.invitations from public, anon, authenticated, service_role;
alter table lcj_hiring.applications add column referral_invitation_id uuid unique references lcj_hiring.invitations(id);

create function public.hiring_employee_invite(p_origin text,p_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare org uuid:=lcj_hiring.referrals_site(p_origin); employee uuid:=auth.uid(); result jsonb;
begin
 if org is null or employee is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then return null; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(employee::text,614));
 if not exists(select 1 from public.employee_memberships m where m.user_id=employee and m.active and m.organization_id=org) then return null; end if;
 if (select count(*) from lcj_hiring.invitations i where i.employee_id=employee and i.organization_id=org and i.created_at>now()-interval '1 day')>=10 then return null; end if;
 insert into lcj_hiring.invitations(organization_id,employee_id,code_hash) values(org,employee,p_hash)
 returning jsonb_build_object('id',id,'expires',expires_at) into result;
 return result;
end; $$;
create function public.hiring_revoke_invite(p_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$ begin
 update lcj_hiring.invitations set revoked_at=now() where id=p_id and employee_id=auth.uid() and used_at is null and revoked_at is null;
 return found; end; $$;
create function public.submit_referred_hiring_application(p_origin text,p_request_id uuid,p_hash text,p_language text,p_application jsonb,p_code_hash text) returns text
language plpgsql security definer set search_path='' as $$
declare org uuid; invitation uuid; result text; old_hash text;
begin
 select h.organization_id into org from lcj_hiring.sites h join public.organizations o on o.id=h.organization_id where o.origin=p_origin for update of h,o;
 if org is null or lcj_hiring.open_site(p_origin) is distinct from org then return 'closed'; end if;
 select request_hash into old_hash from lcj_hiring.applications where organization_id=org and request_id=p_request_id;
 if found then return case when old_hash=p_hash then 'duplicate' else 'conflict' end; end if;
 if lcj_hiring.referrals_site(p_origin) is distinct from org then return 'invalid_referral'; end if;
 select i.id into invitation from lcj_hiring.invitations i join public.employee_memberships m on m.user_id=i.employee_id and m.organization_id=org and m.active
 where i.organization_id=org and i.code_hash=p_code_hash and i.used_at is null and i.revoked_at is null and i.expires_at>now() for update of i,m;
 if not found then return 'invalid_referral'; end if;
 result:=public.submit_hiring_application(p_origin,p_request_id,p_hash,p_language,p_application);
 if result='inserted' then
  update lcj_hiring.invitations set used_at=now() where id=invitation;
  update lcj_hiring.applications set referral_invitation_id=invitation where organization_id=org and request_id=p_request_id;
 end if;
 return result;
end; $$;
create or replace function public.read_hiring_applications(p_origin text,p_before_time timestamptz default null,p_before_id uuid default null)
returns table(id uuid,created_at timestamptz,form_language text,details jsonb)
language plpgsql stable security definer set search_path='' as $$ begin
 if public.hiring_reviewer_access(p_origin)->>'step' is distinct from 'ready' then raise exception 'Hiring access unavailable' using errcode='42501'; end if;
 return query select a.id,a.created_at,a.form_language,case when i.id is null then a.details else a.details||jsonb_build_object('referringEmployee',i.employee_id) end
 from lcj_hiring.applications a join lcj_hiring.site(p_origin) h on h.organization_id=a.organization_id and h.reviewer_id=auth.uid()
 left join lcj_hiring.invitations i on i.id=a.referral_invitation_id and i.organization_id=a.organization_id
 where (p_before_time is null and p_before_id is null) or (a.created_at,a.id)<(p_before_time,p_before_id)
 order by a.created_at desc,a.id desc limit 26; end; $$;
revoke all on function public.hiring_employee_invite(text,text),public.hiring_revoke_invite(uuid),public.submit_referred_hiring_application(text,uuid,text,text,jsonb,text) from public,anon,authenticated,service_role;
grant execute on function public.hiring_employee_invite(text,text),public.hiring_revoke_invite(uuid) to authenticated;
grant execute on function public.submit_referred_hiring_application(text,uuid,text,text,jsonb,text) to service_role;

-- NULL means not approved. An issuer can revoke a still-unused link after signing in again,
-- but cannot recover a raw code, see applicant information, or query a different issuer.
create function public.hiring_my_invitations(p_origin text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare org uuid:=lcj_hiring.referrals_site(p_origin); employee uuid:=auth.uid(); begin
 if not exists(select 1 from public.employee_memberships m where m.organization_id=org and m.user_id=employee and m.active) then return null; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'expires',i.expires_at) order by i.created_at desc) from lcj_hiring.invitations i where i.organization_id=org and i.employee_id=employee and i.used_at is null and i.revoked_at is null and i.expires_at>now()), '[]'::jsonb);
end; $$;
revoke all on function public.hiring_my_invitations(text) from public,anon,authenticated,service_role;
grant execute on function public.hiring_my_invitations(text) to authenticated;
