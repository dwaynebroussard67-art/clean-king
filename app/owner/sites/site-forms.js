'use client';
import { useActionState, useState } from 'react';
import { changeSite } from './actions';
const kinds = {
  school: 'School / Escuela',
  hospital: 'Hospital',
  office: 'Office / Oficina',
  other: 'Other / Otro',
  bathroom: 'Bathroom / Baño',
  classroom: 'Classroom / Aula',
  supply: 'Supplies / Suministros',
  cart: 'Cart / Carrito',
};
const field = (name, label, type = 'text', opts = {}) => (
  <label>
    {label}
    <input name={name} type={type} required {...opts} />
  </label>
);
const select = (name, label, choices, value) => (
  <label>
    {label}
    <select name={name} required defaultValue={value}>
      {choices.map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  </label>
);
const pick = (name, label, items, value) =>
  select(
    name,
    label,
    items.map((i) => [i, kinds[i]]),
    value,
  );
export default function SiteForms({ org, sites, areas, staff, shifts, tz }) {
  const [state, submit, pending] = useActionState(changeSite, null),
    [selected, setSite] = useState('');
  const site = selected || sites[0]?.id || '';
  const local = areas.filter((a) => a.site_id === site);
  const form = (action, title, children) => (
    <details className="ops-panel">
      <summary>{title}</summary>
      <form className="public-form" action={submit}>
        <input type="hidden" name="org" value={org} />
        <input type="hidden" name="action" value={action} />
        <input type="hidden" name="site_id" value={site} />
        {children}
        <button className="btn dark" disabled={pending}>
          {title}
        </button>
      </form>
    </details>
  );
  function siteFields(s) {
    return (
      <>
        {field('name', 'Site name / Nombre del sitio', 'text', { maxLength: 100, defaultValue: s?.name })}
        {field('address', 'Address / Dirección', 'text', { maxLength: 200, defaultValue: s?.address })}
        {pick('site_type', 'Type / Tipo', ['school', 'hospital', 'office', 'other'], s?.site_type)}
        <label>
          <input type="checkbox" name="require_cart_first" defaultChecked={s?.require_cart_first} />
          Require cart confirmation first / Exigir primero confirmación del carrito
        </label>
        <p>
          Optional location check: fill all three or leave blank. / Control opcional: completa los tres o
          déjalos vacíos.
        </p>
        {field('lat', 'Latitude / Latitud', 'number', {
          step: 'any',
          required: false,
          min: -90,
          max: 90,
          defaultValue: s?.lat,
        })}
        {field('lng', 'Longitude / Longitud', 'number', {
          step: 'any',
          required: false,
          min: -180,
          max: 180,
          defaultValue: s?.lng,
        })}
        {field('radius_m', 'Radius (m) / Radio (m)', 'number', {
          required: false,
          min: 10,
          max: 10000,
          defaultValue: s?.radius_m,
        })}
        {s && (
          <label>
            <input type="checkbox" name="active" defaultChecked={s.active} /> Active / Activo
          </label>
        )}
      </>
    );
  }
  function timing(a) {
    return (
      <>
        {field('sort_priority', 'Order / Orden', 'number', { defaultValue: a?.sort_priority ?? 0 })}
        {field('expected_minutes', 'Expected minutes (optional) / Minutos previstos (opcional)', 'number', {
          defaultValue: a?.expected_minutes ?? '',
          min: 1,
          max: 1440,
          required: false,
        })}
        {field(
          'min_seconds_since_prev',
          'Minimum interval, seconds / Intervalo mínimo en segundos',
          'number',
          { min: 0, max: 86400, defaultValue: a?.min_seconds_since_prev ?? 20 },
        )}
        <fieldset>
          <legend>Days / Días</legend>
          {['Sun / Dom', 'Mon / Lun', 'Tue / Mar', 'Wed / Mié', 'Thu / Jue', 'Fri / Vie', 'Sat / Sáb'].map(
            (d, i) => (
              <label key={i}>
                <input
                  type="checkbox"
                  name="days_of_week"
                  value={i}
                  defaultChecked={!a || a.days_of_week.includes(i)}
                />
                {d}
              </label>
            ),
          )}
        </fieldset>
        <small>
          Both times or neither; overnight ends the next day. / Ambas horas o ninguna; el horario nocturno
          termina al día siguiente. ({tz})
        </small>
        {field('window_start', 'Opens / Desde', 'time', {
          required: false,
          defaultValue: a?.window_start?.slice(0, 5),
        })}
        {field('window_end', 'Closes / Hasta', 'time', {
          required: false,
          defaultValue: a?.window_end?.slice(0, 5),
        })}
      </>
    );
  }
  return (
    <>
      <div className="no-print">
        <p role="status">
          {state &&
            (state.ok
              ? 'Saved / Guardado'
              : 'Not saved. Check the fields, permissions and schedule. / No se guardó. Revisa los campos, permisos y horario.')}
        </p>
        {form(
          'invite',
          'Invite worker / Invitar a trabajador',
          <>
            {field('label', 'Worker name / Nombre', 'text', { maxLength: 80 })}
            {field('email', 'Work email / Correo laboral', 'email', { maxLength: 254 })}
            <p>Sends an invitation email. / Envía un correo de invitación.</p>
          </>,
        )}
        {form('site', 'Create site / Crear sitio', siteFields())}
        {sites.length > 0 && (
          <>
            <label>
              Work site / Sitio de trabajo{' '}
              <select value={site} onChange={(e) => setSite(e.target.value)}>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <div key={site}>
              {form('edit_site', 'Edit site / Editar sitio', siteFields(sites.find((s) => s.id === site)))}
            </div>
            {form(
              'area',
              'Add area and print label / Añadir área e imprimir etiqueta',
              <>
                {field('label', 'Area label / Nombre del área', 'text', { maxLength: 100 })}
                {pick('kind', 'Area type / Tipo de área', [
                  'bathroom',
                  'classroom',
                  'supply',
                  'cart',
                  'other',
                ])}
                {timing(null)}
              </>,
            )}
            {local.map((a) => (
              <div key={a.id}>
                {form(
                  'schedule_area',
                  `Edit schedule / Editar horario: ${a.label}`,
                  <>
                    <input type="hidden" name="id" value={a.id} />
                    {field('label', 'Area label / Nombre del área', 'text', {
                      maxLength: 100,
                      defaultValue: a.label,
                    })}
                    <label>
                      <input type="checkbox" name="active" defaultChecked={a.active} /> Active / Activa
                    </label>
                    {timing(a)}
                  </>,
                )}
              </div>
            ))}
            {local.length > 0 &&
              form(
                'print',
                'Rotate and print labels / Renovar e imprimir etiquetas',
                <>
                  <fieldset>
                    <legend>Labels / Etiquetas</legend>
                    {local.map((a) => (
                      <label key={a.id}>
                        <input type="checkbox" name="area" disabled={!a.active} value={a.id} />
                        {a.label}
                      </label>
                    ))}
                  </fieldset>
                  <label>
                    <input type="checkbox" name="confirm" value="yes" required />
                    Old printed codes will stop working. / Los códigos anteriores dejarán de funcionar.
                  </label>
                </>,
              )}
            {staff.length > 0 &&
              form(
                'assign',
                'Assign shift / Asignar turno',
                <>
                  {select(
                    'user_id',
                    'Worker / Trabajador',
                    staff.map((m) => [m.user_id, m.display_name]),
                  )}
                  <small>{tz}</small>
                  {field('starts_at', 'Starts / Inicio', 'datetime-local')}
                  {field('ends_at', 'Ends / Fin', 'datetime-local')}
                </>,
              )}
            {shifts
              .filter((s) => s.site_id === site && s.status === 'scheduled')
              .map((s) => (
                <div key={s.id}>
                  {form(
                    'cancel',
                    `Cancel shift / Cancelar turno: ${staff.find((w) => w.user_id === s.user_id)?.display_name || '—'} · ${new Date(s.starts_at).toLocaleString('en-US', { timeZone: tz })}`,
                    <input type="hidden" name="id" value={s.id} />,
                  )}
                </div>
              ))}
          </>
        )}
      </div>
      {state?.sheet?.length > 0 && (
        <section aria-label="QR labels / Etiquetas QR">
          <button className="btn dark no-print" onClick={() => window.print()}>
            Print sheet / Imprimir hoja
          </button>
          <div className="qr-sheet">
            {state.sheet.map((r, i) => (
              <figure key={i}>
                <img src={r.image} alt="Area QR / QR del área" width="128" height="128" />
                <figcaption>
                  {r.site}
                  <br />
                  <b>{r.label}</b>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
