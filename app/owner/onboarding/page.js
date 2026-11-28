import ConfirmItems from './confirm-items';
import Bi from '../bi';
import { adminClient } from '../../../lib/server/supabase';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { ownerAccess } from '../../../lib/server/access';
import { fieldsByTier, TIER, fieldDef } from '../../../lib/onboarding/manifest.mjs';
import VaultDesk from './vault-desk';
export const dynamic = 'force-dynamic';
export default async function Page({ searchParams }) {
  const a = await ownerAccess((await searchParams)?.org);
  if (!a) redirect('/owner/login');
  const [items, roster, proposals] = await Promise.all([
    a.client.from('sensitive_items').select('id,field_key,subject_key,mask').eq('organization_id', a.org),
    adminClient().rpc('scan_roster', { p_org: a.org, p_actor: a.user.id }),
    a.client
      .from('onboarding_items')
      .select('subject_key,field_key,value')
      .eq('organization_id', a.org)
      .eq('status', 'proposed')
      .order('field_key'),
  ]);
  return (
    <main className="owner-main ops">
      <Link href={'/owner?org=' + a.org}>← Inbox / Bandeja</Link>
      <h1>
        <Bi en="Onboarding" es="Incorporación" />
      </h1>
      <p>
        Only masked records are listed. Never paste identifying numbers into notes or email. / Solo se
        muestran datos enmascarados. Nunca pegues números de identificación en notas o correos.
      </p>
      {items.error || roster.error ? (
        <p>Unavailable / No disponible</p>
      ) : (
        <VaultDesk
          org={a.org}
          items={items.data}
          staff={roster.data}
          fields={fieldsByTier(TIER.SENSITIVE).map(({ key, label, subject, employeeEntry }) => ({
            key,
            label,
            subject,
            employee: !!employeeEntry,
          }))}
        />
      )}
      <details>
        <summary>Business checklist / Lista de la empresa</summary>
        {!proposals.error && (
          <ConfirmItems
            org={a.org}
            items={proposals.data.map((p) => ({
              ...p,
              label: fieldDef(p.field_key)?.label || { en: p.field_key, es: p.field_key },
            }))}
          />
        )}
        {[0, 1].map((i) => (
          <ul key={i}>
            {fieldsByTier(i).map((f) => (
              <li key={f.key}>
                {f.label.en} / {f.label.es}
              </li>
            ))}
          </ul>
        ))}
      </details>
    </main>
  );
}
