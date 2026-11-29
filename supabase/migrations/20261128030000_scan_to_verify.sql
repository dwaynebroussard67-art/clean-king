-- All operational times are database times. No customer/employee data is seeded here.
alter table public.organizations add column timezone text not null default 'America/Chicago';
alter table public.employee_memberships add column display_name text check(char_length(display_name) between 1 and 80), add unique(organization_id,user_id);
create table public.sites(
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations on delete restrict,
 name text not null check(char_length(btrim(name)) between 1 and 100), address text not null check(char_length(btrim(address)) between 1 and 200),
 site_type text not null check(site_type in ('school','hospital','office','other')), require_cart_first boolean not null default false,
 radius_m int check(radius_m between 10 and 10000), lat numeric check(lat between -90 and 90), lng numeric check(lng between -180 and 180),
 active boolean not null default true, created_at timestamptz not null default now(), unique(organization_id,id), check(num_nonnulls(radius_m,lat,lng) in (0,3)));
create table public.site_areas(
 id uuid primary key default gen_random_uuid(), organization_id uuid not null,site_id uuid not null,kind text not null check(kind in ('bathroom','classroom','supply','cart','other')),
 label text not null check(char_length(btrim(label)) between 1 and 100),sort_priority int not null default 0,expected_minutes int check(expected_minutes between 1 and 1440),
 token_hash text not null unique check(token_hash ~ '^[0-9a-f]{64}$'),window_start time,window_end time,days_of_week smallint[] not null default '{0,1,2,3,4,5,6}' check(cardinality(days_of_week) between 1 and 7 and days_of_week <@ array[0,1,2,3,4,5,6]::smallint[] and array_position(days_of_week,null) is null),
 min_seconds_since_prev int not null default 20 check(min_seconds_since_prev between 0 and 86400),active boolean not null default true,created_at timestamptz not null default now(),
 check((window_start is null and window_end is null) or (window_start is not null and window_end is not null and window_start<>window_end)),
 foreign key(organization_id,site_id) references public.sites(organization_id,id),unique(organization_id,site_id,id));
create table public.site_assignments(
 id uuid primary key default gen_random_uuid(), organization_id uuid not null,site_id uuid not null,user_id uuid not null,starts_at timestamptz not null,ends_at timestamptz not null,
 status text not null default 'scheduled' check(status in ('scheduled','cancelled')),check(starts_at<ends_at),
 foreign key(organization_id,site_id) references public.sites(organization_id,id),foreign key(organization_id,user_id) references public.employee_memberships(organization_id,user_id), unique(organization_id,site_id,user_id,id));
create index site_assignments_worker on public.site_assignments(organization_id,user_id,site_id,starts_at,ends_at) where status='scheduled';
create table public.scan_events(
 id uuid primary key default gen_random_uuid(), organization_id uuid not null,site_id uuid,area_id uuid,user_id uuid not null,assignment_id uuid,
 scanned_at timestamptz not null default now(),result text not null check(result in ('accepted','rejected_outside_window','rejected_not_assigned','rejected_duplicate','rejected_inactive')),
 flags text[] not null default '{}',device_hash text check(device_hash ~ '^[0-9a-f]{64}$'),geo_lat numeric check(geo_lat between -90 and 90),geo_lng numeric check(geo_lng between -180 and 180),geo_accuracy_m int check(geo_accuracy_m>=0),
 foreign key(organization_id,user_id) references public.employee_memberships(organization_id,user_id),foreign key(organization_id,site_id,area_id) references public.site_areas(organization_id,site_id,id),
 foreign key(organization_id,site_id,user_id,assignment_id) references public.site_assignments(organization_id,site_id,user_id,id),check(result<>'accepted' or num_nonnulls(site_id,area_id,assignment_id)=3));
create index scan_events_assignment on public.scan_events(organization_id,user_id,assignment_id,scanned_at desc) where result='accepted';
create index scan_events_board on public.scan_events(organization_id,site_id,scanned_at desc);
create function public.scan_event_immutable() returns trigger language plpgsql set search_path='' as $$begin raise exception 'scan_events is append-only';end $$;
revoke all on function public.scan_event_immutable() from public,anon,authenticated,service_role;
create trigger scan_events_no_change before update or delete on public.scan_events for each row execute function public.scan_event_immutable();
DO $$declare t text;begin foreach t in array array['sites','site_areas','site_assignments','scan_events'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
 execute format('create policy owner_read on public.%I for select to authenticated using (public.owns_organization(organization_id) and (select public.is_business_owner()) and organization_id in (select m.organization_id from public.owner_memberships m where m.user_id=auth.uid() and m.active and m.role=''owner''))',t);
end loop;end $$;
grant select on public.sites,public.site_assignments to authenticated;
grant select(id,organization_id,site_id,kind,label,sort_priority,expected_minutes,window_start,window_end,days_of_week,min_seconds_since_prev,active,created_at) on public.site_areas to authenticated;
grant select(id,organization_id,site_id,area_id,user_id,assignment_id,scanned_at,result,flags) on public.scan_events to authenticated;
-- A non-exposed, read-only predicate view avoids granting users access to the operator stop table.
create schema lcj_scan_internal;
revoke all on schema lcj_scan_internal from public,anon,authenticated,service_role;
grant usage on schema lcj_scan_internal to authenticated;
create view lcj_scan_internal.my_active_business with (security_barrier=true) as
 select m.organization_id from public.employee_memberships m join public.organizations o on o.id=m.organization_id and o.status='active' join public.owner_access_control c on c.singleton and c.enabled where m.user_id=(select auth.uid()) and m.active;
revoke all on lcj_scan_internal.my_active_business from public,anon,authenticated,service_role;
grant select on lcj_scan_internal.my_active_business to authenticated;
create policy employee_own_events on public.scan_events for select to authenticated using(user_id=(select auth.uid()) and organization_id in (select organization_id from lcj_scan_internal.my_active_business));
create view public.scan_area_durations with (security_invoker=true) as
 with gaps as (select id,organization_id,site_id,area_id,assignment_id,user_id,scanned_at,extract(epoch from scanned_at-lag(scanned_at) over(partition by organization_id,assignment_id,user_id order by scanned_at,id))::int as seconds from public.scan_events where result='accepted'),
 medians as (select organization_id,area_id,percentile_cont(0.5) within group(order by seconds) as median_seconds from gaps group by organization_id,area_id)
 select g.*,m.median_seconds from gaps g join medians m using(organization_id,area_id);
revoke all on public.scan_area_durations from public,anon,authenticated,service_role;
grant select on public.scan_area_durations to authenticated;

create function public.record_scan(p_org uuid,p_user uuid,p_token_hash text,p_device_hash text,p_lat numeric,p_lng numeric,p_accuracy int)
returns table(result text,area_label text,flags text[]) language plpgsql security definer set search_path='' as $$
declare a public.site_areas; s public.sites; shift public.site_assignments; prev public.scan_events;
 local_now timestamp; workday date; tz text; usual text; dist float8; f text[]:='{}'; outcome text:='accepted';
begin
 -- This row lock serializes duplicate checks and rolling signals for a worker, across instances.
 perform 1 from public.employee_memberships m where m.organization_id=p_org and m.user_id=p_user for update;
 -- Never invent a membership or leak whether a code exists in another business.
 if not found then return query select 'rejected_not_assigned'::text,null::text,f;return;end if;
 if not public.rate_limit_hit(encode(sha256(convert_to('scan:'||p_org||':'||p_user,'UTF8')),'hex'),24,60) then return query select 'rate_limited',null::text,f;return;end if;
 if not exists(select 1 from public.employee_memberships m join public.organizations o on o.id=m.organization_id and o.status='active' join public.owner_access_control c on c.singleton and c.enabled where m.organization_id=p_org and m.user_id=p_user and m.active) then
  insert into public.scan_events(organization_id,user_id,result) values(p_org,p_user,'rejected_inactive');return query select 'rejected_inactive',null::text,f;return;
 end if;
 select * into a from public.site_areas where organization_id=p_org and token_hash=p_token_hash for share;
 select * into s from public.sites where organization_id=p_org and id=a.site_id for share;
 select * into shift from public.site_assignments where organization_id=p_org and user_id=p_user and site_id=s.id and status='scheduled' and starts_at<=now() and ends_at>now() order by starts_at desc,id limit 1 for share;
 select timezone into tz from public.organizations where id=p_org;
 local_now:=now() at time zone tz; workday:=local_now::date;
 if a.window_start>a.window_end and local_now::time<a.window_end then workday:=workday-1;end if;
 if a.id is null or not a.active or not s.active then outcome:='rejected_inactive';
 elsif shift.id is null then outcome:='rejected_not_assigned';
 elsif not(extract(dow from workday)::int=any(a.days_of_week)) or
   (a.window_start<a.window_end and not(local_now::time>=a.window_start and local_now::time<a.window_end)) or
   (a.window_start>a.window_end and local_now::time>=a.window_end and local_now::time<a.window_start) then outcome:='rejected_outside_window';
 elsif exists(select 1 from public.scan_events e where e.assignment_id=shift.id and e.area_id=a.id and e.result='accepted' and e.scanned_at>now()-interval '30 minutes') then outcome:='rejected_duplicate';
 elsif s.require_cart_first and a.kind not in ('supply','cart') and not exists(select 1 from public.scan_events e where e.assignment_id=shift.id and e.result='accepted' and 'cart_confirmed'=any(e.flags)) then outcome:='rejected_outside_window'; f:=array['cart_first_required'];
 else
  select * into prev from public.scan_events e where e.assignment_id=shift.id and e.result='accepted' order by e.scanned_at desc,e.id desc limit 1;
  if prev.scanned_at>now()-make_interval(secs=>a.min_seconds_since_prev) then f:=array_append(f,'too_fast');end if;
  if exists(select 1 from public.scan_events e join public.site_areas prior on prior.id=e.area_id where e.assignment_id=shift.id and e.result='accepted' and prior.sort_priority>a.sort_priority) then f:=array_append(f,'out_of_sequence');end if;
  if (select count(*) from public.scan_events e where e.organization_id=p_org and e.user_id=p_user and e.result='accepted' and e.scanned_at>now()-interval '60 seconds')>=5 then f:=array_append(f,'burst');end if;
  select e.device_hash into usual from public.scan_events e where e.organization_id=p_org and e.user_id=p_user and e.result='accepted' and e.device_hash is not null group by e.device_hash order by count(*) desc,max(e.scanned_at) desc,e.device_hash limit 1;
  if usual<>p_device_hash then f:=array_append(f,'new_device');end if;
  if a.kind in ('cart','supply') then f:=array_append(f,'cart_confirmed');end if;
 end if;
 -- Only persist coarse, explicitly shared location during an actual assignment. Accuracy is uncertainty, not proof.
 if shift.id is null or p_lat is null or p_lng is null or p_accuracy is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 or p_accuracy not between 0 and 100000 then p_lat:=null;p_lng:=null;p_accuracy:=null;
 else p_lat:=round(p_lat,3);p_lng:=round(p_lng,3);
 dist:=6371000*acos(least(1.0,greatest(-1.0,sin(radians(s.lat))*sin(radians(p_lat))+cos(radians(s.lat))*cos(radians(p_lat))*cos(radians(p_lng-s.lng)))));
 if s.radius_m is not null and dist>s.radius_m+p_accuracy+80 then f:=array_append(f,'far_from_site');end if;end if;
 insert into public.scan_events(organization_id,user_id,site_id,area_id,assignment_id,result,flags,device_hash,geo_lat,geo_lng,geo_accuracy_m) values(p_org,p_user,s.id,a.id,shift.id,outcome,f,p_device_hash,p_lat,p_lng,p_accuracy);
 return query select outcome,case when shift.id is not null then a.label end,f;
end $$;
revoke all on function public.record_scan(uuid,uuid,text,text,numeric,numeric,int) from public,anon,authenticated,service_role;
grant execute on function public.record_scan(uuid,uuid,text,text,numeric,numeric,int) to service_role;

-- Owner commands are service-only. The server supplies a verified session actor. Column whitelist is deliberate.
create function public.manage_scan_site(p_org uuid,p_actor uuid,p_action text,p_data jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid; site uuid:=(p_data->>'site_id')::uuid; item uuid:=(p_data->>'id')::uuid; tz text; user_key uuid; st timestamptz; en timestamptz;
begin
 if not public.vault_actor_is_owner(p_org,p_actor) then raise exception 'not authorized' using errcode='42501';end if;
 if p_action='site' then insert into public.sites(organization_id,name,address,site_type,require_cart_first,radius_m,lat,lng) values(p_org,p_data->>'name',p_data->>'address',p_data->>'site_type',coalesce((p_data->>'require_cart_first')::boolean,false),(p_data->>'radius_m')::int,(p_data->>'lat')::numeric,(p_data->>'lng')::numeric) returning id into saved;
 elsif p_action='edit_site' then update public.sites set name=p_data->>'name',address=p_data->>'address',site_type=p_data->>'site_type',require_cart_first=(p_data->>'require_cart_first')::boolean,lat=(p_data->>'lat')::numeric,lng=(p_data->>'lng')::numeric,radius_m=(p_data->>'radius_m')::int,active=(p_data->>'active')::boolean where organization_id=p_org and id=site returning id into saved;
 elsif p_action='area' then insert into public.site_areas(organization_id,site_id,kind,label,sort_priority,expected_minutes,token_hash,window_start,window_end,days_of_week,min_seconds_since_prev) values(p_org,site,p_data->>'kind',p_data->>'label',(p_data->>'sort_priority')::int,(p_data->>'expected_minutes')::int,p_data->>'token_hash',(p_data->>'window_start')::time,(p_data->>'window_end')::time,array(select jsonb_array_elements_text(p_data->'days_of_week')::smallint),(p_data->>'min_seconds_since_prev')::int) returning id into saved;
 elsif p_action='rotate' then update public.site_areas set token_hash=p_data->>'token_hash' where organization_id=p_org and site_id=site and id=item and active returning id into saved;
 elsif p_action='schedule_area' then update public.site_areas set label=coalesce(p_data->>'label',label),active=coalesce((p_data->>'active')::boolean,active),sort_priority=(p_data->>'sort_priority')::int,window_start=(p_data->>'window_start')::time,window_end=(p_data->>'window_end')::time,days_of_week=array(select jsonb_array_elements_text(p_data->'days_of_week')::smallint),expected_minutes=(p_data->>'expected_minutes')::int,min_seconds_since_prev=(p_data->>'min_seconds_since_prev')::int where organization_id=p_org and id=item returning id into saved;
 elsif p_action='assign' then select timezone into tz from public.organizations where id=p_org;user_key:=(p_data->>'user_id')::uuid;
 perform 1 from public.employee_memberships where user_id=user_key and organization_id=p_org and active for update;if not found then raise exception 'invalid worker';end if;
 st:=(p_data->>'starts_at')::timestamp at time zone tz;en:=(p_data->>'ends_at')::timestamp at time zone tz;
 if exists(select 1 from public.site_assignments where user_id=user_key and status='scheduled' and starts_at<en and ends_at>st) then raise exception 'overlapping assignment';end if;
 insert into public.site_assignments(organization_id,site_id,user_id,starts_at,ends_at) values(p_org,site,user_key,st,en) returning id into saved;
 elsif p_action='cancel' then update public.site_assignments set status='cancelled' where id=item and organization_id=p_org returning id into saved;end if;
 if saved is null then raise exception 'invalid change';end if;return saved;
end $$;
create function public.scan_roster(p_org uuid,p_actor uuid) returns table(user_id uuid,display_name text) language sql stable security definer set search_path='' as $$select m.user_id,coalesce(m.display_name,left(m.user_id::text,8)) from public.employee_memberships m where public.vault_actor_is_owner(p_org,p_actor) and m.organization_id=p_org and m.active order by 2,1$$;
create function public.enroll_scan_employee(p_org uuid,p_actor uuid,p_user uuid,p_label text) returns void language plpgsql security definer set search_path='' as $$begin
 if not public.vault_actor_is_owner(p_org,p_actor) then raise exception 'not authorized';end if;
 insert into public.employee_memberships(organization_id,user_id,display_name) values(p_org,p_user,p_label);end $$;
revoke all on function public.manage_scan_site(uuid,uuid,text,jsonb),public.scan_roster(uuid,uuid),public.enroll_scan_employee(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.manage_scan_site(uuid,uuid,text,jsonb),public.scan_roster(uuid,uuid) to service_role;
grant execute on function public.enroll_scan_employee(uuid,uuid,uuid,text) to service_role;
-- Local calendar day (including 23/25-hour DST days). Keyset paging is shared by screen and CSV.
create function public.scan_day_events(p_org uuid,p_day date,p_site uuid default null,p_time timestamptz default null,p_id uuid default null)
returns table(id uuid,scanned_at timestamptz,site_id uuid,area_id uuid,area_label text,site_name text,user_id uuid,result text,flags text[],seconds int,median_seconds float8)
language sql stable security invoker set search_path='' as $$
 select e.id,e.scanned_at,e.site_id,e.area_id,a.label,s.name,e.user_id,e.result,e.flags,d.seconds,d.median_seconds
 from public.scan_events e join public.organizations o on o.id=e.organization_id left join public.sites s on s.id=e.site_id left join public.site_areas a on a.id=e.area_id left join public.scan_area_durations d on d.id=e.id
 where public.is_business_owner() and public.owns_organization(p_org) and e.organization_id=p_org and (p_site is null or e.site_id=p_site)
 and e.scanned_at>=p_day::timestamp at time zone o.timezone and e.scanned_at<(p_day+1)::timestamp at time zone o.timezone and (p_time is null or (e.scanned_at,e.id)<(p_time,p_id))
 order by e.scanned_at desc,e.id desc limit 250;
$$;
revoke all on function public.scan_day_events(uuid,date,uuid,timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.scan_day_events(uuid,date,uuid,timestamptz,uuid) to authenticated;
create function public.rotate_site_codes(p_org uuid,p_actor uuid,p_site uuid,p_codes jsonb) returns void language plpgsql security definer set search_path='' as $$declare entry jsonb;begin
 if not public.vault_actor_is_owner(p_org,p_actor) or jsonb_typeof(p_codes)<>'array' or jsonb_array_length(p_codes) not between 1 and 100 then raise exception 'invalid change';end if;
 for entry in select value from jsonb_array_elements(p_codes) order by value->>'id' loop
 perform public.manage_scan_site(p_org,p_actor,'rotate',entry||jsonb_build_object('site_id',p_site));end loop;
end $$;
revoke all on function public.rotate_site_codes(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.rotate_site_codes(uuid,uuid,uuid,jsonb) to service_role;
