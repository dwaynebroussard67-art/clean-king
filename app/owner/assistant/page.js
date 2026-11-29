import Link from 'next/link';
import { headers } from 'next/headers';
import PublicHeader from '../../public/header';
import { bubblesBinding } from '../../../lib/server/bubbles-routes';
import { ownerLoginEnabled } from '../../../lib/server/supabase';
import Dashboard from './dashboard';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Bubbles owner dashboard', robots: { index: false, follow: false } };
export default async function AssistantPage({ searchParams }) {
  const cfg = bubblesBinding((await headers()).get('host'));
  const settings = (await searchParams)?.tab === 'settings';
  return (
    <div className="public-page">
      <PublicHeader showLanguageSwitch={false} />
      <main className="owner-main assistant-owner">
        <Link href="/" className="back-link">
          ← Public site
        </Link>
        <div className="mini-label">PRIVATE OWNER WORKSPACE</div>
        <h1>Bubbles dashboard.</h1>
        <p className="public-intro">
          Set up the site guide visitors can talk to, and work privately with Bubbles. Only the approved owner
          can change the connection.
        </p>
        {cfg ? (
          <Dashboard
            operationsEnabled={ownerLoginEnabled()}
            url={cfg.url}
            publishableKey={cfg.key}
            origin={cfg.origin}
            startInSettings={settings}
          />
        ) : (
          <div className="public-card">
            <h2>Owner connection not configured here</h2>
            <p>
              No provider key can be entered at this address yet. On the approved production site, the
              administrator must enable the Bubbles server setting and configure the operations connection.
              Then sign in here with the approved owner account and a second factor.
            </p>
          </div>
        )}
        <p>
          <Link href="/owner/hiring">Private hiring inbox</Link> · <Link href="/owner">Operations inbox</Link>
        </p>
      </main>
    </div>
  );
}
