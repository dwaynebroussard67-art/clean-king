-- Bubbles configuration and admission are per site. No prompts, conversations, applicant or employee details.
create schema lcj_bubbles;
revoke all on schema lcj_bubbles from public,anon,authenticated,service_role;
create sequence lcj_bubbles.revision;
revoke all on sequence lcj_bubbles.revision from public,anon,authenticated,service_role;
create table lcj_bubbles.settings (
 org uuid primary key references public.organizations(id), version integer not null default 1,
 provider text not null check(provider in ('openai','anthropic')), model text not null,
 sealed text not null check(sealed like 'v2.%' and length(sealed)<1800), key_version integer not null check(key_version>0), last_four text not null check(length(last_four)=4),
 include_counts boolean not null default false, owner_on boolean not null, public_on boolean not null default false, tone text not null check(tone in ('friendly','concise','professional')),
 public_notes text not null check(length(public_notes)<=600), owner_notes text not null check(length(owner_notes)<=800),
 owner_limit integer not null check(owner_limit between 0 and 1000), public_limit integer not null check(public_limit between 0 and 1000),
 checked_at timestamptz not null default now()
);
create table lcj_bubbles.months (org uuid not null references public.organizations(id), month date not null, public_n integer not null default 0, owner_n integer not null default 0, primary key(org,month));
create table lcj_bubbles.minutes (org uuid not null references public.organizations(id), audience text not null, bucket text not null, minute timestamptz not null, n integer not null,primary key(org,audience,bucket));
revoke all on all tables in schema lcj_bubbles from public,anon,authenticated,service_role;
alter table lcj_bubbles.settings enable row level security;
alter table lcj_bubbles.months enable row level security;
alter table lcj_bubbles.minutes enable row level security;
create function lcj_bubbles.site(p_origin text) returns uuid language plpgsql stable security definer set search_path='' as $$ begin
 return (select o.id from public.organizations o join public.owner_access_control c on c.singleton and c.enabled
 join public.owner_memberships m on m.user_id=o.owner_id and m.organization_id=o.id and m.role='owner' and m.active
 join auth.users u on u.id=o.owner_id and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 where o.status='active' and o.origin=p_origin and not exists(select 1 from public.organizations other where other.origin=p_origin and other.id<>o.id)); end;
$$;
-- Called as the authenticated user. A password alone never unlocks configuration or owner chat.
create function public.bubbles_owner_access(p_origin text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare site uuid:=lcj_bubbles.site(p_origin); uid uuid:=auth.uid(); claims jsonb:=auth.jwt(); begin
 if not exists(select 1 from public.organizations where id=site and owner_id=uid) then return '{"step":"denied"}'; end if;
 if claims->>'aal'='aal2' and exists(select 1 from auth.sessions s join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id and f.status='verified' and f.factor_type::text in ('totp','webauthn') join auth.mfa_amr_claims m on m.session_id=s.id and m.authentication_method::text in ('totp','mfa/totp','mfa/webauthn') and m.updated_at between now()-interval '8 hours' and now() where s.id::text=claims->>'session_id' and s.user_id=uid and s.aal='aal2' and (s.not_after is null or s.not_after>now())) then return jsonb_build_object('step','ready','org',site); end if;
 return '{"step":"factor"}'; end; $$;
create function lcj_bubbles.is_owner(site uuid,actor uuid) returns boolean language sql stable security definer set search_path='' as $$ select exists(select 1 from public.organizations where id=site and owner_id=actor); $$;
-- Access is pre-verified on every request by the server. These RPCs additionally bind the actor to the exact site.
create function public.bubbles_admin_settings(p_origin text,p_actor uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare site uuid:=lcj_bubbles.site(p_origin); r lcj_bubbles.settings; begin
 if not lcj_bubbles.is_owner(site,p_actor) then return null; end if;
 select * into r from lcj_bubbles.settings where org=site; if not found then return '{"version":0}'; end if;
 return jsonb_build_object('version',r.version,'provider',r.provider,'model',r.model,'keyVersion',r.key_version,'lastFour',r.last_four,'publicOn',r.public_on,'ownerOn',r.owner_on,'includeCounts',r.include_counts,'tone',r.tone,'publicNotes',r.public_notes,'ownerNotes',r.owner_notes,'ownerLimit',r.owner_limit,'publicLimit',r.public_limit,'checkedAt',r.checked_at);
end; $$;
create function public.bubbles_update_settings(p_origin text,p_actor uuid,p_version integer,p_options jsonb,p_sealed text,p_last_four text,p_key_version integer,p_remove boolean) returns text language plpgsql security definer set search_path='' as $$
declare site uuid:=lcj_bubbles.site(p_origin); r lcj_bubbles.settings; begin
 if not lcj_bubbles.is_owner(site,p_actor) then return 'denied'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(site::text,912));
 select * into r from lcj_bubbles.settings where org=site for update;
 if p_version is distinct from coalesce(r.version,0) then return 'conflict'; end if;
 if p_remove then delete from lcj_bubbles.settings where org=site; return 'removed'; end if;
 if p_sealed is null and (r.org is null or p_options->>'provider' is distinct from r.provider or p_options->>'model' is distinct from r.model) then return 'key_required'; end if;
 insert into lcj_bubbles.settings(org,version,provider,model,sealed,key_version,last_four,include_counts,owner_on,public_on,tone,public_notes,owner_notes,owner_limit,public_limit,checked_at)
 values(site,nextval('lcj_bubbles.revision'),p_options->>'provider',p_options->>'model',coalesce(p_sealed,r.sealed),coalesce(p_key_version,r.key_version),coalesce(p_last_four,r.last_four),coalesce((p_options->>'includeCounts')::boolean,false),(p_options->>'ownerOn')::boolean,(p_options->>'publicOn')::boolean,p_options->>'tone',p_options->>'publicNotes',p_options->>'ownerNotes',(p_options->>'ownerLimit')::integer,(p_options->>'publicLimit')::integer,case when p_sealed is null then r.checked_at else now() end)
 on conflict(org) do update set version=excluded.version,provider=excluded.provider,model=excluded.model,sealed=excluded.sealed,key_version=excluded.key_version,last_four=excluded.last_four,include_counts=excluded.include_counts,owner_on=excluded.owner_on,public_on=excluded.public_on,tone=excluded.tone,public_notes=excluded.public_notes,owner_notes=excluded.owner_notes,owner_limit=excluded.owner_limit,public_limit=excluded.public_limit,checked_at=excluded.checked_at;
 return 'saved'; end; $$;
create function public.bubbles_public_enabled(p_origin text) returns boolean language sql stable security definer set search_path='' as $$ select exists(select 1 from lcj_bubbles.settings where org=lcj_bubbles.site(p_origin) and public_on and public_limit>0); $$;
-- Separate monthly pools; a public request can never spend a private turn. Failed calls still use a reservation.
create function public.bubbles_reserve(p_origin text,p_actor uuid,p_audience text,p_ip_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare site uuid:=lcj_bubbles.site(p_origin); r lcj_bubbles.settings; mt date:=(date_trunc('month',now() at time zone 'UTC'))::date; mn timestamptz:=date_trunc('minute',now()); ledger lcj_bubbles.months; begin
 if site is null or p_audience not in ('public','owner') or p_audience is null or p_ip_hash is null or p_ip_hash !~ '^[a-f0-9]{64}$' then return '{"state":"offline"}';end if;
 select * into r from lcj_bubbles.settings where org=site for update;
 if not found or (p_audience='owner' and (not r.owner_on or not lcj_bubbles.is_owner(site,p_actor))) or (p_audience='public' and (not r.public_on or p_actor is not null)) then return '{"state":"offline"}';end if;
 insert into lcj_bubbles.months(org,month) values(site,mt) on conflict do nothing;
 select * into ledger from lcj_bubbles.months where org=site and month=mt;
 if (p_audience='owner' and ledger.owner_n>=r.owner_limit) or (p_audience='public' and ledger.public_n>=r.public_limit) then return '{"state":"budget"}';end if;
 delete from lcj_bubbles.minutes where org=site and minute<>mn;
 if exists(select 1 from lcj_bubbles.minutes where org=site and audience=p_audience and ((bucket=p_ip_hash and n>=4) or (bucket='site' and n>=16))) then return '{"state":"rate"}'; end if;
 insert into lcj_bubbles.minutes as m(org,audience,bucket,minute,n) values(site,p_audience,p_ip_hash,mn,1),(site,p_audience,'site',mn,1) on conflict(org,audience,bucket) do update set n=m.n+1;
 update lcj_bubbles.months set owner_n=owner_n+(p_audience='owner')::integer,public_n=public_n+(p_audience='public')::integer where org=site and month=mt;
 return jsonb_build_object('state','ok','org',site,'provider',r.provider,'model',r.model,'sealed',r.sealed,'keyVersion',r.key_version,'tone',r.tone,'includeCounts',p_audience='owner' and r.include_counts,'notes',case when p_audience='public' then r.public_notes else r.owner_notes end);
end; $$;
revoke all on all functions in schema lcj_bubbles from public,anon,authenticated,service_role;
revoke all on function public.bubbles_owner_access(text),public.bubbles_admin_settings(text,uuid),public.bubbles_update_settings(text,uuid,integer,jsonb,text,text,integer,boolean),public.bubbles_public_enabled(text),public.bubbles_reserve(text,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.bubbles_owner_access(text) to authenticated;
grant execute on function public.bubbles_admin_settings(text,uuid),public.bubbles_update_settings(text,uuid,integer,jsonb,text,text,integer,boolean),public.bubbles_public_enabled(text),public.bubbles_reserve(text,uuid,text,text) to service_role;
