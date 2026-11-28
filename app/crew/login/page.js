import { ownerLoginEnabled } from '../../../lib/server/supabase';
export default async function CrewLogin({ searchParams }) {
  const sent = (await searchParams)?.state === 'sent';
  return (
    <main className="public-main">
      <div className="public-card">
        <h1>Crew sign-in / Acceso del equipo</h1>
        {!ownerLoginEnabled() ? (
          <p>Sign-in unavailable. / Acceso no disponible.</p>
        ) : sent ? (
          <p role="status">
            If eligible, open the email link on this phone. / Si tienes acceso, abre el enlace en este
            teléfono.
          </p>
        ) : (
          <form className="public-form" method="post" action="/api/auth/link">
            <input type="hidden" name="crew" value="yes" />
            <label>
              Work email / Correo de trabajo
              <input name="email" type="email" autoComplete="email" required maxLength={254} />
            </label>
            <button className="btn dark">Send sign-in link / Enviar enlace</button>
          </form>
        )}
      </div>
    </main>
  );
}
