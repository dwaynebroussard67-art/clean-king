-- An opt-in hiring desk, separate from the demo applicants, outbox, onboarding and AI.
-- No backfill, account creation or automatic enrollment. Applying this alone opens nothing.
create schema lcj_hiring;
revoke all on schema lcj_hiring from public, anon, authenticated, service_role;

-- Only a DB operator can designate a reviewer and approve their specific WebAuthn factor.
-- A hiring reviewer needs NO general-purpose owner_membership or project dashboard access.
create table lcj_hiring.sites (
  organization_id uuid primary key references public.organizations(id) on delete restrict,
  reviewer_id uuid not null references auth.users(id) on delete restrict,
  active boolean not null default true,
  applications_open boolean not null default false,
  approved_factor_id uuid,
  approved_at timestamptz,
  check ((approved_factor_id is null) = (approved_at is null))
);
create table lcj_hiring.applications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  request_id uuid not null,
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  form_language text not null check (form_language in ('en','es')),
  details jsonb not null check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 16384
    and details ?& array['firstName','phone','area','shifts','transportation','languages']
    and details - array['firstName','phone','area','shifts','transportation','languages','experienceLevel',
      'commercialExperience','residentialExperience','equipmentExperience','trainingWillingness'] = '{}'::jsonb),
  created_at timestamptz not null default now(),
  unique (organization_id, request_id)
);
create index hiring_application_page_idx on lcj_hiring.applications(organization_id, created_at desc, id desc);
alter table lcj_hiring.sites enable row level security;
alter table lcj_hiring.applications enable row level security;
revoke all on all tables in schema lcj_hiring from public, anon, authenticated, service_role;

-- Do not use LIMIT 1 to guess where someone's application belongs. Duplicate origins close hiring.
create function lcj_hiring.site(p_origin text) returns setof lcj_hiring.sites
language sql stable security definer set search_path = '' as $$
  select h.* from lcj_hiring.sites h
  join public.organizations o on o.id=h.organization_id and o.owner_id=h.reviewer_id
  join public.owner_access_control c on c.singleton and c.enabled
  where h.active and o.status='active' and o.origin=p_origin
    and not exists (select 1 from public.organizations other where other.origin=p_origin and other.id<>o.id)
    and not exists (select 1 from public.owner_memberships m where m.organization_id=o.id
                    and m.user_id=h.reviewer_id and not m.active);
$$;

-- These are managed Supabase Auth relations. No Auth table grants are made to API roles.
create function lcj_hiring.factor_ready(site lcj_hiring.sites) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return site.approved_at between now()-interval '90 days' and now() and exists (
    select 1 from auth.mfa_factors f join auth.users u on u.id=f.user_id
    where f.user_id=site.reviewer_id and f.id=site.approved_factor_id
      and f.factor_type='webauthn' and f.status='verified'
      and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
  );
end; $$;

create function lcj_hiring.open_site(p_origin text) returns uuid
language sql stable security definer set search_path = '' as $$
  select h.organization_id from lcj_hiring.site(p_origin) h where h.applications_open and lcj_hiring.factor_ready(h);
$$;
create function public.hiring_is_open(p_origin text) returns boolean
language sql stable security definer set search_path = '' as $$
  select lcj_hiring.open_site(p_origin) is not null;
$$;

-- Serialize admissions per business. Fixed-window/in-process counters reset across instances;
-- these rolling limits use committed submissions. Identical retries do not consume quota.
create function public.submit_hiring_application(p_origin text, p_request_id uuid, p_hash text, p_language text, p_application jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare site lcj_hiring.sites; old_hash text; digits text;
begin
  select h.* into site from lcj_hiring.sites h join public.organizations o on o.id=h.organization_id
    where o.origin=p_origin for update of h, o;
  if not found or lcj_hiring.open_site(p_origin) is distinct from site.organization_id then return 'closed'; end if;
  select a.request_hash into old_hash from lcj_hiring.applications a
    where a.organization_id=site.organization_id and a.request_id=p_request_id;
  if found then return case when old_hash=p_hash then 'duplicate' else 'conflict' end; end if;
  digits := regexp_replace(p_application->>'phone','[^0-9]','','g');
  if char_length(digits) not between 10 and 15 then return 'invalid'; end if;
  if (select count(*) from lcj_hiring.applications a where a.organization_id=site.organization_id
        and a.created_at > now()-interval '1 hour') >= 60
    or (select count(*) from lcj_hiring.applications a where a.organization_id=site.organization_id
        and a.created_at > now()-interval '24 hours' and regexp_replace(a.details->>'phone','[^0-9]','','g')=digits) >= 3
  then return 'limited'; end if;
  insert into lcj_hiring.applications(organization_id,request_id,request_hash,form_language,details)
    values (site.organization_id,p_request_id,p_hash,p_language,p_application);
  return 'inserted';
end; $$;

-- Derive identity/assurance from the signed caller and managed Auth session, never from a form field,
-- an email match, user_metadata or a service-role claim. Closing intake does not close the inbox.
create function public.hiring_reviewer_access(p_origin text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare site lcj_hiring.sites; claims jsonb := auth.jwt();
begin
  select * into site from lcj_hiring.site(p_origin) h where h.reviewer_id=auth.uid();
  if not found then return '{"step":"denied"}'; end if;
  if site.approved_factor_id is null then return '{"step":"enroll"}'; end if;
  if lcj_hiring.factor_ready(site) is not true then return '{"step":"pending"}'; end if;
  if claims->>'aal'='aal2' and exists (
    select 1 from auth.sessions s join auth.mfa_amr_claims m on m.session_id=s.id
    where s.id::text=claims->>'session_id' and s.user_id=site.reviewer_id and s.aal='aal2'
      and s.factor_id=site.approved_factor_id and (s.not_after is null or s.not_after > now())
      and m.authentication_method='mfa/webauthn' and m.updated_at between now()-interval '8 hours' and now()
  ) then return '{"step":"ready"}'; end if;
  return jsonb_build_object('step','verify','factorId',site.approved_factor_id);
end; $$;

create function public.read_hiring_applications(p_origin text, p_before_time timestamptz default null, p_before_id uuid default null)
returns table(id uuid, created_at timestamptz, form_language text, details jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.hiring_reviewer_access(p_origin)->>'step' is distinct from 'ready' then
    raise exception 'Hiring access unavailable' using errcode='42501';
  end if;
  return query select a.id, a.created_at, a.form_language, a.details from lcj_hiring.applications a
    join lcj_hiring.site(p_origin) h on h.organization_id=a.organization_id and h.reviewer_id=auth.uid()
    where (p_before_time is null and p_before_id is null) or (a.created_at,a.id)<(p_before_time,p_before_id)
    order by a.created_at desc, a.id desc limit 26;
end; $$;

revoke all on all functions in schema lcj_hiring from public, anon, authenticated, service_role;
revoke all on function public.hiring_is_open(text), public.submit_hiring_application(text,uuid,text,text,jsonb),
  public.hiring_reviewer_access(text), public.read_hiring_applications(text,timestamptz,uuid) from public, anon, authenticated, service_role;
grant execute on function public.hiring_is_open(text), public.submit_hiring_application(text,uuid,text,text,jsonb) to service_role;
grant execute on function public.hiring_reviewer_access(text), public.read_hiring_applications(text,timestamptz,uuid) to authenticated;
