import 'server-only';
import { createClient } from '@supabase/supabase-js';

// Both hiring RPCs receive the same validated destination as the review desk, never the operations client.
export function hiringAdminClient({ url, serviceKey }) {
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
