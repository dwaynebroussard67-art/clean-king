import { redirect, notFound } from 'next/navigation';
import { referralsEnabled, sessionClient } from '../../../lib/server/supabase';
import ScannerClient from './scanner-client';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'QR Scanner',
  robots: { index: false, follow: false },
};

export default async function CrewScanPage() {
  if (!referralsEnabled()) notFound();

  const client = await sessionClient();
  if (!client) redirect('/owner/login');

  const { data: { user } = {}, error } = await client.auth.getUser();
  if (error || !user) redirect('/owner/login');

  const { data: member } = await client
    .from('employee_memberships')
    .select('active')
    .eq('user_id', user.id)
    .maybeSingle();
  if (!member?.active) redirect('/not-approved');

  return (
    <main style={{ padding: '1.5rem' }}>
      <ScannerClient />
    </main>
  );
}
