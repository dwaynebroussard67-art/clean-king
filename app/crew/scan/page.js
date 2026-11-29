import { redirect } from 'next/navigation';
import Link from 'next/link';
import { referralsEnabled } from '../../../lib/server/supabase';
import { cookies } from 'next/headers';
import { workerAccess } from '../../../lib/server/access';
import { unpack, seconds } from '../../../lib/server/session-window.mjs';
import ScannerClient from './scanner-client';
import { signOut } from '../../owner/actions';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Crew scan / Registro del equipo', robots: { index: false } };
export default async function CrewScan() {
  if (!(await workerAccess())) redirect('/crew/login');
  const v = unpack('scan', (await cookies()).get('lcj_scan')?.value, process.env.SUPABASE_SERVICE_ROLE_KEY);
  return (
    <main className="public-main">
      <div className="public-card">
        <ScannerClient pending={!!v && v.exp >= seconds()} />
        {(referralsEnabled() || process.env.HIRING_REFERRALS_ENABLED==='true') && <p><Link href="/crew/referrals">Employee referrals / Referencias de empleados</Link></p>}
        <form action={signOut}>
          <button className="btn light">Sign out / Salir</button>
        </form>
      </div>
    </main>
  );
}
