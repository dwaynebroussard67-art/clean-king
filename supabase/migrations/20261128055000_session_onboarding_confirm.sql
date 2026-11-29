-- Keep the selected business, but derive the confirming actor from the signed caller.
create function public.confirm_my_org_onboarding(p_org uuid,p_fields text[]) returns integer
language sql security definer set search_path='' as $$
 select public.confirm_org_onboarding(p_org,auth.uid(),p_fields);
$$;
revoke all on function public.confirm_org_onboarding(uuid,uuid,text[]) from service_role;
revoke all on function public.confirm_my_org_onboarding(uuid,text[]) from public,anon,authenticated,service_role;
grant execute on function public.confirm_my_org_onboarding(uuid,text[]) to authenticated;
