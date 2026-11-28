import { headers } from 'next/headers';
import IntakePage from '../public/intake-page';
import { adminClient, intakeConfig, referralsEnabled } from '../../lib/server/supabase';
import { hiringIntakeConfig,privateHiringSelected } from '../../lib/hiring-config.mjs';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Crew application' };

export default async function Apply({ searchParams }) {
  const lang = (await searchParams)?.lang === 'es' ? 'es' : 'en';
  const config = hiringIntakeConfig(process.env, (await headers()).get('host'));
  let live = false;
  if (config) {
    try {
      const result = await adminClient()?.rpc('hiring_is_open', { p_origin: config.origin });
      live = !result?.error && result?.data === true;
    } catch { /* A missing migration, suspended business or provider outage must not advertise an open form. */ }
  }
  return <IntakePage key={lang} kind="application" initialLang={lang} liveHiring={live} hiringContact={live ? config.contact : undefined}
    referralsEnabled={!live && referralsEnabled()} siteKey={live ? config.siteKey : privateHiringSelected(process.env) ? null : intakeConfig()?.siteKey || null} />;
}
