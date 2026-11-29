-- Confirmation needs the selected franchise rather than an arbitrary first membership.
create function public.confirm_org_onboarding(p_org uuid,p_actor uuid,p_fields text[]) returns int language plpgsql security definer set search_path='' as $$declare n int;begin
 if not public.vault_actor_is_owner(p_org,p_actor) then raise exception 'not authorized';end if;
 update public.onboarding_items set status='confirmed',confirmed_by=p_actor,confirmed_at=now(),updated_at=now() where organization_id=p_org and status='proposed' and (p_fields is null or field_key=any(p_fields));get diagnostics n=row_count;return n;
end $$;
revoke all on function public.confirm_org_onboarding(uuid,uuid,text[]) from public,anon,authenticated,service_role;
grant execute on function public.confirm_org_onboarding(uuid,uuid,text[]) to service_role;
-- An outstanding bearer link must not outlive the issuing owner's authority.
-- Recheck on consumption, in the transaction that burns it (not just in the UI).
create or replace function public.peek_sensitive_request(p_token_hash text)
returns table(organization_id uuid, subject_key text, field_keys text[], state text)
language sql stable security definer set search_path='' as $$
 select r.organization_id,r.subject_key,r.field_keys,case when r.used_at is not null then 'used' when r.expires_at<=now() then 'expired' else 'open' end
 from public.sensitive_requests r where r.token_hash=p_token_hash and public.vault_actor_is_owner(r.organization_id,r.created_by);
$$;
alter function public.submit_sensitive_items(text,jsonb) rename to consume_checked_sensitive_items;
revoke all on function public.consume_checked_sensitive_items(text,jsonb) from public,anon,authenticated,service_role;
create function public.submit_sensitive_items(p_token_hash text,p_items jsonb) returns text language plpgsql security definer set search_path='' as $$declare r public.sensitive_requests; begin
 select * into r from public.sensitive_requests where token_hash=p_token_hash for update;
 if not found or not public.vault_actor_is_owner(r.organization_id,r.created_by) then return 'invalid';end if;
 return public.consume_checked_sensitive_items(p_token_hash,p_items);
end $$;
revoke all on function public.submit_sensitive_items(text,jsonb),public.peek_sensitive_request(text) from public,anon,authenticated,service_role;
grant execute on function public.submit_sensitive_items(text,jsonb),public.peek_sensitive_request(text) to service_role;
