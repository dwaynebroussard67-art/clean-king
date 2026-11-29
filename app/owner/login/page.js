import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { hiringReviewConfig } from '../../../lib/hiring-config.mjs';
import PublicHeader from '../../public/header';
import { requestLink } from '../actions';
import { signedInDestination } from '../../../lib/server/auth-destination.js';
import { ownerLoginEnabled, sessionClient } from '../../../lib/server/supabase.js';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Owner access', robots: { index: false, follow: false } };

export default async function Login({ searchParams }) {
  if (hiringReviewConfig(process.env, (await headers()).get('host'))) redirect('/owner/hiring');
  const params = await searchParams;
  const state = params?.state;
  const enabled = ownerLoginEnabled();
  if (enabled) {
    const client = await sessionClient();
    if (client) {
      const { data, error } = await client.auth.getUser();
      if (!error && data?.user?.id) redirect(await signedInDestination(client, data.user.id));
    }
  }

  return (
    <div className="public-page">
      <PublicHeader showLanguageSwitch={false} />
      <main className="public-main">
        <div className="public-card">
          <div className="mini-label">OWNER ACCESS</div>
          <h1>Welcome back.</h1>
          <p className="public-intro">Private workspace for the business owner. Access is restricted to explicitly approved accounts.</p>
          {!enabled ? (
            <div className="inline-notice">Owner sign-in is not configured. Passkeys and approved-device controls are required before launch.</div>
          ) : (
            <>
              <div className="inline-notice">Development access only: email links do not yet provide passkey or approved-device protection.</div>
              {state === 'sent' ? (
                <p className="intake-success" role="status">If the account is eligible, a sign-in link has been sent. Open it on this device.</p>
              ) : (
                <form className="public-form" action={requestLink}>
                  <label>Email address<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
                  {state === 'invalid' && <p className="form-error">Could not sign in. Please try again.</p>}
                  <button className="btn dark public-submit">Send sign-in link</button>
                </form>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
