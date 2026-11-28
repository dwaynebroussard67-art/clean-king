import Bi from '../bi';
import { adminClient } from '../../../lib/server/supabase';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ownerAccess } from '../../../lib/server/access';
import { boardDate, dayPages } from '../../../lib/server/scan-board.mjs';
export const dynamic = 'force-dynamic';
const labels = {
  accepted: 'Recorded / Registrado',
  rejected_duplicate: 'Repeat / Repetido',
  rejected_inactive: 'Inactive or unknown / Inactivo o desconocido',
  rejected_not_assigned: 'No assignment / Sin turno',
  rejected_outside_window: 'Outside window / Fuera de horario',
  too_fast: 'Short interval / Intervalo corto',
  out_of_sequence: 'Order changed / Orden distinto',
  burst: 'Many scans / Varios escaneos',
  new_device: 'Different device / Otro dispositivo',
  far_from_site: 'Outside radius / Fuera del radio',
  cart_first_required: 'Cart needed / Falta carrito',
  cart_confirmed: 'Cart confirmed / Carrito confirmado',
};
export default async function Scans({ searchParams }) {
  const p = await searchParams;
  const a = await ownerAccess(p.org);
  if (!a) redirect('/owner/login');
  const { org, client: c } = a;
  const [places, areas, staff, info] = await Promise.all([
    c.from('sites').select('id,name').eq('organization_id', org).order('name'),
    c
      .from('site_areas')
      .select('id,label,site_id')
      .eq('organization_id', org)
      .eq('active', true)
      .order('sort_priority'),
    adminClient().rpc('scan_roster', { p_org: org, p_actor: a.user.id }),
    c.from('organizations').select('timezone').eq('id', org).single(),
  ]);
  const unavailable = <p role="alert">Report unavailable. / Informe no disponible.</p>;
  if ([places, areas, staff, info].some((r) => r.error)) return unavailable;
  const tz = info.data.timezone,
    site = p.site || '',
    names = new Map(staff.data.map((x) => [x.user_id, x.display_name])),
    done = new Map(),
    recent = [];
  let day;
  try {
    day = boardDate(p.date, tz);
    for await (const rows of dayPages(c, org, day, site)) {
      for (const r of rows) {
        if (r.result === 'accepted' && !done.has(r.area_id)) done.set(r.area_id, r);
        if (recent.length < 250) recent.push(r);
      }
    }
  } catch {
    return unavailable;
  }
  const stamp = (v) =>
    new Date(v).toLocaleTimeString('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  return (
    <main className="owner-main ops">
      <Link href={'/owner?org=' + org}>← Inbox / Bandeja</Link>
      <h1>
        <Bi en="Completion board" es="Registro de tareas" />
      </h1>
      <form className="public-form">
        <input type="hidden" name="org" value={org} />
        <label>
          Date / Fecha ({tz})<input type="date" name="date" defaultValue={day} />
        </label>
        <label>
          Site / Sitio
          <select name="site" defaultValue={site}>
            <option value="">All / Todos</option>
            {places.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <button className="btn dark">Show / Mostrar</button>
      </form>
      <a href={'/owner/scans/export?' + new URLSearchParams({ org, date: day, site })}>
        Download CSV / Descargar CSV
      </a>
      {places.data
        .filter((s) => !site || s.id === site)
        .map((s) => (
          <section key={s.id}>
            <h2>{s.name}</h2>
            <ul>
              {areas.data
                .filter((x) => x.site_id === s.id)
                .map((x) => {
                  const r = done.get(x.id);
                  return (
                    <li key={x.id}>
                      <b>{x.label}</b> —{' '}
                      {r
                        ? `✓ ${names.get(r.user_id) || r.user_id.slice(0, 8)} · ${stamp(r.scanned_at)} · Median / Mediana: ${r.median_seconds == null ? '—' : Math.round(r.median_seconds) + ' s'}`
                        : 'Not recorded / Sin registro'}
                    </li>
                  );
                })}
            </ul>
          </section>
        ))}
      <h2>Latest 250 attempts / Últimos 250 intentos</h2>
      <ul>
        {recent.map((r) => (
          <li key={r.id}>
            {stamp(r.scanned_at)} · {r.site_name} {r.area_label} ·{' '}
            {names.get(r.user_id) || r.user_id.slice(0, 8)} · {labels[r.result]}{' '}
            {r.seconds != null && ` · ${r.seconds} s`} {r.flags.map((f) => labels[f]).join(' · ')}
          </li>
        ))}
      </ul>
      <p>
        Intervals measure time between scans, not time cleaning. A photo of a QR can be scanned elsewhere
        during an assigned shift. Review flags, optional location and spot checks with workers; a flag is not
        misconduct. Rotating displays are a future option. / Los intervalos miden el tiempo entre escaneos, no
        la limpieza. Una foto del QR se puede escanear desde otro lugar durante el turno. Revisa las señales,
        la ubicación opcional y las verificaciones con el equipo; una señal no demuestra una falta. Las
        pantallas rotativas son una opción futura.
      </p>
    </main>
  );
}
