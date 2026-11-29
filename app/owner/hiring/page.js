import Link from 'next/link';
import { headers } from 'next/headers';
import PublicHeader from '../../public/header';
import { hiringReviewConfig } from '../../../lib/hiring-config.mjs';
import HiringDesk from './hiring-desk';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Hiring inbox', robots: { index: false, follow: false } };

export default async function HiringPage() {
  const config = hiringReviewConfig(process.env, (await headers()).get('host'));
  return <div className="public-page"><PublicHeader showLanguageSwitch={false} /><main className="public-main hiring-desk">
    <div className="public-card"><div className="mini-label">OWNER ACCESS</div><h1>Hiring inbox.</h1>
      {config ? <HiringDesk origin={config.origin} url={config.url} publishableKey={config.key} /> :
        <p className="inline-notice">Private hiring access is not available here. No applications are displayed.</p>}
      <p><Link href="/owner/assistant">Bubbles owner dashboard</Link> · Separate sign-in and permissions.</p>
    </div></main></div>;
}
