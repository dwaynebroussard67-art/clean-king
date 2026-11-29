-- Administrative holds cover litigation and employment records linked outside this system.
alter table public.applicants add column retention_hold boolean not null default false;
alter table public.leads add column retention_hold boolean not null default false;
alter table lcj_hiring.applications add column retention_hold boolean not null default false;
create function public.purge_expired_intake(p_org uuid,p_months int default 12)
returns table(applications int,leads int,private_applications int) language plpgsql security definer set search_path='' as $$
declare cutoff timestamptz; apps uuid[]; quotes uuid[]; n1 int;n2 int;n3 int;
begin
 if p_org is null or p_months is null or p_months not between 1 and 120 then raise exception 'invalid retention policy';end if;
 cutoff:=now()-make_interval(months=>p_months);
 select array(select a.id from public.applicants a where a.organization_id=p_org and a.created_at<cutoff and not a.retention_hold and a.status<>'hired' and not exists(select 1 from public.employee_onboarding h where h.applicant_id=a.id) order by a.created_at,a.id for update skip locked limit 500) into apps;
 select array(select l.id from public.leads l where l.organization_id=p_org and l.created_at<cutoff and not l.retention_hold order by l.created_at,l.id for update skip locked limit 500) into quotes;
 delete from public.application_notifications where organization_id=p_org and (applicant_id=any(apps) or lead_id=any(quotes));
 delete from public.referral_attributions where organization_id=p_org and application_id=any(apps);
 delete from public.applicants where organization_id=p_org and id=any(apps);get diagnostics n1=row_count;
 delete from public.leads where organization_id=p_org and id=any(quotes);get diagnostics n2=row_count;
 delete from lcj_hiring.applications where id in(select id from lcj_hiring.applications where organization_id=p_org and not retention_hold and created_at<cutoff order by created_at,id for update skip locked limit 500);get diagnostics n3=row_count;
 return query select n1,n2,n3;
end $$;
revoke all on function public.purge_expired_intake(uuid,int) from public,anon,authenticated,service_role;
grant execute on function public.purge_expired_intake(uuid,int) to service_role;
