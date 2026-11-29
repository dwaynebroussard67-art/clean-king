import 'server-only';
import { createClient } from '@supabase/supabase-js';

// Both hiring RPCs receive the same validated destination as the review desk, never the operations client.
export function hiringAdminClient({ url, serviceKey }) {
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function hiringReferralsOpen(config) {
  if(!config?.referrals)return false;
  try {const {data,error}=await hiringAdminClient(config).rpc('hiring_referrals_open',{p_origin:config.origin});return !error && data===true;}
  catch{return false;}
}
