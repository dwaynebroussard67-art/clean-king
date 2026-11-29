import { headers } from 'next/headers';
import IntakePage from '../public/intake-page';
import { intakeConfig, referralsEnabled } from '../../lib/server/supabase';
import { hiringAdminClient, hiringReferralsOpen } from '../../lib/server/hiring-client';
import { hiringIntakeConfig, privateHiringSelected } from '../../lib/hiring-config.mjs';
import { arenaPreviewEnabled } from '../../lib/preview-gate.mjs';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Crew application' };

export default async function Apply({ searchParams }) {
  const lang = (await searchParams)?.lang === 'es' ? 'es' : 'en';
  if (!privateHiringSelected(process.env)) {
    const siteKey = intakeConfig()?.siteKey || null;
    return <IntakePage key={lang} kind="application" initialLang={lang} siteKey={siteKey}
      referralsEnabled={!!siteKey && referralsEnabled()} previewOnly={!siteKey && arenaPreviewEnabled(process.env)} />;
  }

  const config = hiringIntakeConfig(process.env, (await headers()).get('host'));
  if (config) {
    try {
      const { data, error } = await hiringAdminClient(config).rpc('hiring_is_open', { p_origin: config.origin });
      if (!error && data === true) return <IntakePage key={lang} kind="application" initialLang={lang}
        liveHiring referralsEnabled={await hiringReferralsOpen(config)} siteKey={config.siteKey} hiringContact={config.contact} />;
    } catch { /* No approved inbox, no real form. Never substitute the shared application flow. */ }
  }
  return <IntakePage key={lang} kind="application" initialLang={lang} siteKey={null} />;
}
