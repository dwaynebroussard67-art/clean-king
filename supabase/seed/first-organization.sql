-- Edit these two NULLs in a PRIVATE operator session after verifying the owner's identity.
-- Does not create Auth users, transfer ownership, reactivate memberships, or send messages.
begin;
lock table public.organizations in share row exclusive mode;
do $$
declare verified_user uuid := null; canonical_origin text := null; org uuid; existing public.organizations;
begin
 if verified_user is null or canonical_origin is null or canonical_origin !~ '^https://[a-z0-9.-]+(:[0-9]+)?$' or not exists(select 1 from auth.users where id=verified_user) then raise exception 'Set a verified Auth UUID and canonical HTTPS origin first';end if;
 if (select count(*) from public.organizations where origin=canonical_origin)>1 then raise exception 'Ambiguous origin';end if;
 select * into existing from public.organizations where origin=canonical_origin;
 if found then
  if existing.owner_id<>verified_user or existing.status<>'active' or existing.slug<>'louisiana-commercial-janitor' then raise exception 'Existing binding differs; stop';end if;
  org:=existing.id;
 else insert into public.organizations(name,slug,owner_id,origin) values('Louisiana Commercial Janitor','louisiana-commercial-janitor',verified_user,canonical_origin) returning id into org;
 end if;
 insert into public.owner_memberships(user_id,organization_id,role) values(verified_user,org,'owner') on conflict(user_id,organization_id) do nothing;
 if not exists(select 1 from public.owner_memberships where user_id=verified_user and organization_id=org and role='owner' and active) then raise exception 'Membership needs operator review';end if;
end $$;
commit;
