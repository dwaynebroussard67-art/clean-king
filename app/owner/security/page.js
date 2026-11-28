import Bi from '../bi';
import { redirect } from 'next/navigation';
import { ownerAccess } from '../../../lib/server/access';
import SecurityForm from './security-form';
export const dynamic = 'force-dynamic';
export default async function Security({ searchParams }) {
  const a = await ownerAccess((await searchParams)?.org);
  if (!a) redirect('/owner/login');
  const f = await a.client.auth.mfa.listFactors();
  return (
    <main className="public-main">
      <div className="public-card">
        <h1>
          <Bi en="Authenticator" es="Autenticador" />
        </h1>
        <p>
          Use your authenticator app before accessing sensitive records. / Usa tu aplicación de autenticación
          antes de acceder a registros sensibles.
        </p>
        {f.error ? (
          <p>Unavailable / No disponible</p>
        ) : (
          <SecurityForm org={a.org} factor={f.data.totp[0]?.id || ''} />
        )}
      </div>
    </main>
  );
}
