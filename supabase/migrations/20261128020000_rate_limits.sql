-- Infrastructure, not business records: public unauthenticated endpoints have no tenant membership.
-- Keys include namespace/deployment (or tenant for scans); store no raw IP, email, user ID or token.
create table public.rate_limits(key text not null check(length(key)=64), window_start timestamptz not null, count int not null check(count>0), primary key(key,window_start));
create index rate_limits_expiry on public.rate_limits(window_start);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from public,anon,authenticated,service_role;
create function public.rate_limit_hit(p_key text,p_limit int,p_window_seconds int) returns boolean
language plpgsql security definer set search_path='' as $$
declare hit int;
begin
 if p_key is null or p_key !~ '^[a-f0-9]{64}$' or p_limit is null or p_limit not between 1 and 10000 or p_window_seconds is null or p_window_seconds not between 1 and 86400 then return false; end if;
 insert into public.rate_limits as r(key,window_start,count) values(p_key,to_timestamp(floor(extract(epoch from now())/p_window_seconds)*p_window_seconds),1)
 on conflict(key,window_start) do update set count=r.count+1 where r.count<p_limit returning count into hit;
 return hit is not null;
end $$;
create function public.clean_rate_limits() returns void language sql security definer set search_path='' as $$ delete from public.rate_limits where window_start<now()-interval '2 days'; $$;
revoke all on function public.rate_limit_hit(text,int,int),public.clean_rate_limits() from public,anon,authenticated,service_role;
grant execute on function public.rate_limit_hit(text,int,int),public.clean_rate_limits() to service_role;
