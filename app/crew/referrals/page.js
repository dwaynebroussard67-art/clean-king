import Link from 'next/link';
import { headers } from 'next/headers';
import { hiringIntakeConfig,hiringReviewConfig,privateHiringSelected } from '../../../lib/hiring-config.mjs';
import { hiringReferralsOpen } from '../../../lib/server/hiring-client';
import HiringInvites from './hiring-invites';
import PublicHeader from '../../public/header';
import { referralsEnabled, sessionClient } from '../../../lib/server/supabase';
import InviteForm from './invite-form';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Employee referrals', robots: { index: false, follow: false } };

const copy = {
  en: {
    title: 'Employee referrals',
    unavailable: 'Employee referrals are not available yet.',
    signInPrompt: 'Sign in with your employee account to continue.',
    signIn: 'Sign in',
    denied: 'Access is limited to active, approved test employees.',
  },
  es: {
    title: 'Referencias de empleados',
    unavailable: 'Las referencias de empleados aún no están disponibles.',
    signInPrompt: 'Inicia sesión con tu cuenta de empleado para continuar.',
    signIn: 'Iniciar sesión',
    denied: 'El acceso está limitado a empleados de prueba activos y aprobados.',
  },
};

function MessageCard({ lang, title, children }) {
  const nextLang = lang === 'es' ? 'en' : 'es';
  const switchLabel = lang === 'es' ? 'English' : 'Español';
  return (
    <div className="public-page" lang={lang}>
      <PublicHeader lang={lang} showLanguageSwitch={false} />
      <main className="public-main">
        <div className="public-card">
          <div className="public-language">
            <Link href={nextLang === 'es' ? '/crew/referrals?lang=es' : '/crew/referrals'} lang={nextLang}>
              {switchLabel}
            </Link>
          </div>
          <h1>{title}</h1>
          {children}
        </div>
      </main>
    </div>
  );
}

export default async function Referrals({ searchParams }) {
  const lang = (await searchParams)?.lang === 'es' ? 'es' : 'en';
  const t = copy[lang];

  if (privateHiringSelected(process.env)) {
    const host = (await headers()).get('host'), cfg = hiringIntakeConfig(process.env,host);
    const desk = await hiringReferralsOpen(cfg) && hiringReviewConfig(process.env,host);
    return <MessageCard lang={lang} title={t.title}>{desk ? <HiringInvites url={desk.url} publishableKey={desk.key} origin={desk.origin} es={lang==='es'} /> : <p>{t.unavailable}</p>}</MessageCard>;
  }
  if (!referralsEnabled()) {
    return <MessageCard lang={lang} title={t.title}>
      <p className="inline-notice">{t.unavailable}</p>
    </MessageCard>;
  }

  let client;
  try {
    client = await sessionClient();
  } catch {
    client = null;
  }
  if (!client) {
    return <MessageCard lang={lang} title={t.title}>
      <p>{t.signInPrompt}</p>
      <Link href="/crew/login">{t.signIn}</Link>
    </MessageCard>;
  }

  let user;
  try {
    const { data, error } = await client.auth.getUser();
    if (!error) user = data?.user;
  } catch {
    user = null;
  }
  if (!user) {
    return <MessageCard lang={lang} title={t.title}>
      <p>{t.signInPrompt}</p>
      <Link href="/crew/login">{t.signIn}</Link>
    </MessageCard>;
  }

  let member;
  try {
    const { data, error } = await client
      .from('employee_memberships')
      .select('active')
      .eq('user_id', user.id)
      .maybeSingle();
    if (!error) member = data;
  } catch {
    member = null;
  }
  if (!member?.active) {
    return <MessageCard lang={lang} title={t.title}>
      <p>{t.denied}</p>
    </MessageCard>;
  }

  let totals;
  let totalsError = null;
  try {
    const result = await client.rpc('employee_referral_totals');
    totals = result.data;
    totalsError = result.error;
  } catch {
    totalsError = new Error('totals_unavailable');
  }
  let invitations = [];
  let invitationsError = false;
  try {
    const result = await client.rpc('my_referral_invitations');
    if (result.error || !Array.isArray(result.data)) invitationsError = true;
    else invitations = result.data;
  } catch {
    invitationsError = true;
  }
  return (
    <div className="public-page" lang={lang}>
      <PublicHeader lang={lang} showLanguageSwitch={false} />
      <main className="public-main">
        <div className="public-card">
          <InviteForm initialLang={lang} created={totals?.[0]?.created ?? 0} submitted={totals?.[0]?.submitted ?? 0} totalsError={!!totalsError} invitations={invitations} invitationsError={invitationsError} />
        </div>
      </main>
    </div>
  );
}
