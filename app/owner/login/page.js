import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { hiringReviewConfig } from '../../../lib/hiring-config.mjs';
import PublicHeader from '../../public/header';
import { signedInDestination } from '../../../lib/server/auth-destination.js';
import { ownerLoginEnabled, sessionClient } from '../../../lib/server/supabase.js';

export const dynamic = 'force-dynamic';

export default async function Login({ searchParams }) {
  if (!ownerLoginEnabled() && hiringReviewConfig(process.env, (await headers()).get('host'))) redirect('/owner/hiring');
  const params = await searchParams;
  const state = params?.state;
  const enabled = ownerLoginEnabled();
  if (enabled && params?.reauth !== '1') {
    const client = await sessionClient();
    if (client) {
      const { data, error } = await client.auth.getUser();
      if (!error && data?.user?.id) redirect(await signedInDestination(client, data.user.id));
    }
  }

  return (
    <div className="public-page">
      <PublicHeader />
      <main className="public-main">
        <div className="public-card">
          <div className="mini-label">OWNER ACCESS / ACCESO DEL PROPIETARIO</div>
          <h1>Welcome back. / Te damos la bienvenida.</h1>
          <p className="public-intro">Owner access is restricted to explicitly approved accounts. / El acceso del propietario está limitado a cuentas aprobadas explícitamente.</p>
          {!enabled ? (
            <div className="inline-notice">Owner sign-in is not configured. / El acceso del propietario no está configurado.</div>
          ) : (
            <>

              {state === 'sent' ? (
                <p className="intake-success" role="status">If the account is eligible, a sign-in link has been sent. Open it on this device. / Si la cuenta es elegible, se envió un enlace de acceso. Ábrelo en este dispositivo.</p>
              ) : (
                <form className="public-form" action="/api/auth/link" method="post">
                  <label>Email address / Correo electrónico<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
                  {state === 'invalid' && <p className="form-error">Could not sign in. Please try again. / No se pudo iniciar sesión. Inténtalo de nuevo.</p>}
                  <button className="btn dark public-submit">Send sign-in link / Enviar enlace de acceso</button>
                </form>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
