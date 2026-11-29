-- One durable job per intake record; existing leases, attempts and idempotency keys survive.
alter table public.application_notifications alter column applicant_id drop not null,
  add column lead_id uuid unique references public.leads(id) on delete restrict,
  add constraint exactly_one_intake_record check (num_nonnulls(applicant_id,lead_id)=1);
grant select (lead_id) on public.application_notifications to authenticated;
drop policy if exists "Owner reads notification status" on public.application_notifications;
create policy "Owners read organization deliveries" on public.application_notifications for select to authenticated
 using (public.is_business_owner() and public.owns_organization(organization_id));
create function public.enqueue_quote_notification() returns trigger language plpgsql security definer set search_path='' as $$
begin insert into public.application_notifications(lead_id,organization_id) values(new.id,new.organization_id); return new; end $$;
revoke all on function public.enqueue_quote_notification() from public,anon,authenticated,service_role;
create trigger enqueue_quote_notification after insert on public.leads for each row execute function public.enqueue_quote_notification();
-- Resolve the deployment, never a caller-supplied tenant. Ambiguous origins fail closed.
create function public.intake_org(p_origin text) returns uuid language sql stable security definer set search_path='' as $$
 select case when count(*)=1 and bool_and(o.status='active') then (array_agg(o.id))[1] end from public.organizations o join public.owner_access_control c on c.singleton and c.enabled where o.origin=p_origin;
$$;
revoke all on function public.intake_org(text) from public,anon,authenticated,service_role;
grant execute on function public.intake_org(text) to service_role;
drop function public.claim_application_notification();
create function public.claim_application_notification(p_org uuid) returns table(notification_id uuid,claim_token uuid,kind text,organization_id uuid,first_name text,phone text,area text,shifts text[],transportation boolean,languages text[],referrer text,contact_name text,email text,building_type text,size text,frequency text)
language plpgsql security definer set search_path='' as $$
begin
 update public.application_notifications n set status='failed',last_error='lease_expired',locked_at=null,lease_token=null
 where n.organization_id=p_org and n.status='processing' and n.locked_at<now()-interval '2 minutes' and n.attempts>=8;
 return query with next_job as (select n.id from public.application_notifications n where n.organization_id=p_org and n.attempts<8 and
 ((n.status='pending' and n.available_at<=now()) or (n.status='processing' and n.locked_at<now()-interval '2 minutes'))
 order by n.created_at,n.id for update skip locked limit 1), claimed as (
 update public.application_notifications n set status='processing',attempts=n.attempts+1,locked_at=now(),lease_token=gen_random_uuid() from next_job j where n.id=j.id returning n.*)
 select c.id,c.lease_token,case when c.lead_id is null then 'application' else 'quote' end,c.organization_id,a.first_name,coalesce(a.phone,l.phone),a.area,a.shifts,a.transportation,a.languages,a.referrer,l.contact_name,l.email,l.building_type,l.size,l.frequency
 from claimed c left join public.applicants a on a.id=c.applicant_id and a.organization_id=p_org left join public.leads l on l.id=c.lead_id and l.organization_id=p_org where a.id is not null or l.id is not null;
end $$;
drop function public.finish_application_notification(uuid,uuid,boolean);
create or replace function public.finish_application_notification(p_org uuid, p_id uuid, p_lease uuid, p_success boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare affected integer;
begin
  if p_id is null or p_lease is null or p_success is null then return false; end if;
  update public.application_notifications n set
    status = case when p_success then 'sent' when n.attempts >= 8 then 'failed' else 'pending' end,
    sent_at = case when p_success then now() else null end,
    available_at = case when p_success then n.available_at else now() + make_interval(secs => least(3600, (60 * power(2, n.attempts - 1))::integer)) end,
    last_error = case when p_success then null else 'delivery_failed' end,
    locked_at = null, lease_token = null
  where n.organization_id=p_org and n.id = p_id and n.status = 'processing' and n.lease_token = p_lease and n.locked_at >= now() - interval '2 minutes';
  get diagnostics affected = row_count;
  return affected = 1;
end; $$;
drop function public.application_notification_health();
-- Aggregate queue health only; never expose applicant or delivery details.
create function public.application_notification_health(p_org uuid)
returns table(failed_count bigint, overdue_count bigint)
language sql stable security definer set search_path = '' as $$
  select
    count(*) filter (where n.status='failed'),
    count(*) filter (where (n.status='pending' and n.available_at < now()-interval '15 minutes')
      or (n.status='processing' and n.locked_at < now()-interval '2 minutes'))
  from public.application_notifications n where n.organization_id=p_org;
$$;
revoke all on function public.claim_application_notification(uuid),public.finish_application_notification(uuid,uuid,uuid,boolean),public.application_notification_health(uuid) from public,anon,authenticated,service_role;
grant execute on function public.claim_application_notification(uuid),public.finish_application_notification(uuid,uuid,uuid,boolean),public.application_notification_health(uuid) to service_role;

-- Required to scope idempotent retry reconciliation, without exposing any contact columns.
grant select(organization_id) on public.applicants,public.leads to service_role;
