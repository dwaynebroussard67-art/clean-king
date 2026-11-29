'use client';
import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
const label = (f) => `${f.label.en} / ${f.label.es}`;
export default function VaultDesk({ org, items, staff, fields }) {
  const router = useRouter(),
    [link, setLink] = useState(''),
    [reveal, show] = useState(null),
    [msg, set] = useState(''),
    [busy, wait] = useState(false),
    lock = useRef(false);
  useEffect(() => {
    const clear = () => {
      if (document.hidden) {
        show(null);
        setLink('');
      }
    };
    document.addEventListener('visibilitychange', clear);
    return () => document.removeEventListener('visibilitychange', clear);
  }, []);
  useEffect(() => {
    if (!reveal) return;
    const t = setTimeout(() => show(null), 30000);
    return () => clearTimeout(t);
  }, [reveal]);
  async function submit(e, op, extra = {}) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true;
    wait(true);
    set('');
    show(null);
    setLink('');
    const form = e.currentTarget,
      f = new FormData(form);
    const body = { ...Object.fromEntries(f), ...extra };
    if (op === 'employee-link') body.fieldKeys = f.getAll('field');
    if (op === 'sensitive') body.subjectKey = fields.find((x) => x.key === body.fieldKey)?.subject;
    form.reset();
    try {
      const r = await fetch('/api/owner/onboarding/' + op, {
        method: op === 'revoke' ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json', 'x-lcj-organization': org },
        body: JSON.stringify(body),
        cache: 'no-store',
      });
      const d = await r.json();
      if (!r.ok) {
        set(d.error === 'step_up_required' ? 'recent' : d.error === 'mfa_required' ? 'mfa' : 'failed');
        return;
      }
      if (op === 'reveal') show({ id: body.itemId, value: d.value });
      else if (op === 'employee-link') setLink(location.origin + '/onboard#token=' + d.token);
      else router.refresh();
      set('saved');
    } catch {
      set('failed');
    } finally {
      wait(false);
      lock.current = false;
    }
  }
  return (
    <>
      <p role="status">
        {msg === 'mfa' ? (
          <a href={'/owner/security?org=' + org}>Verify with authenticator / Verificar con autenticador</a>
        ) : msg === 'recent' ? (
          <a href="/owner/login?reauth=1">
            Sign in again by email, then verify your authenticator / Vuelve a entrar por correo y verifica tu
            autenticador
          </a>
        ) : msg === 'saved' ? (
          'Done / Listo'
        ) : msg === 'failed' ? (
          'Not completed. Check the fields and access. / No se completó. Revisa los datos y el acceso.'
        ) : (
          ''
        )}
      </p>
      <section className="ops-panel">
        <h2>Employee link / Enlace para trabajador</h2>
        {!staff.length ? (
          <p>Enroll a worker under Sites first. / Primero registra un trabajador en Sitios.</p>
        ) : (
          <form className="public-form" onSubmit={(e) => submit(e, 'employee-link')}>
            <label>
              Worker / Trabajador
              <select name="employeeKey">
                {staff.map((w) => (
                  <option key={w.user_id} value={w.user_id}>
                    {w.display_name}
                  </option>
                ))}
              </select>
            </label>
            <fieldset>
              <legend>Requested fields / Campos solicitados</legend>
              {fields
                .filter((f) => f.employee)
                .map((f) => (
                  <label key={f.key}>
                    <input type="checkbox" name="field" value={f.key} />
                    {label(f)}
                  </label>
                ))}
            </fieldset>
            <button disabled={busy} className="btn dark">
              Issue one-time link / Crear enlace de un uso
            </button>
          </form>
        )}
        {link && (
          <label>
            Share privately; expires in 24 hours / Compartir en privado; vence en 24 horas
            <input readOnly value={link} onFocus={(e) => e.target.select()} />
          </label>
        )}
      </section>
      <details className="ops-panel">
        <summary>Store owner or business field / Guardar dato del propietario o la empresa</summary>
        <form className="public-form" onSubmit={(e) => submit(e, 'sensitive')}>
          <label>
            Field / Campo
            <select name="fieldKey">
              {fields
                .filter((f) => !f.employee)
                .map((f) => (
                  <option key={f.key} value={f.key}>
                    {label(f)}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Value / Valor
            <input name="value" type="password" autoComplete="off" required />
          </label>
          <button className="btn dark" disabled={busy}>
            Encrypt and store / Cifrar y guardar
          </button>
        </form>
      </details>
      <h2>Masked records / Registros enmascarados</h2>
      {items.map((i) => (
        <section className="ops-panel" key={i.id}>
          <b>
            {fields.find((f) => f.key === i.field_key)
              ? label(fields.find((f) => f.key === i.field_key))
              : i.field_key}{' '}
            · {staff.find((w) => `employee:${w.user_id}` === i.subject_key)?.display_name} · {i.mask}
          </b>
          <form
            className="public-form"
            onSubmit={(e) => submit(e, e.nativeEvent.submitter.value, { itemId: i.id })}
          >
            <label>
              Reason / Motivo
              <select name="reason" required defaultValue="">
                <option value="" disabled>
                  Choose / Elegir
                </option>
                <option value="payroll_verification">Payroll verification / Verificación de nómina</option>
                <option value="identity_verification">
                  Identity verification / Verificación de identidad
                </option>
                <option value="employee_requested">Worker request / Petición del trabajador</option>
                <option value="retention_expired">Retention expired / Plazo vencido</option>
              </select>
            </label>
            <button disabled={busy} value="reveal" className="btn light">
              Reveal for 30 seconds / Mostrar por 30 segundos
            </button>
            <button
              disabled={busy}
              value="revoke"
              className="btn light"
              onClick={(e) => {
                if (!confirm('Delete this field permanently? / ¿Eliminar este campo de forma permanente?'))
                  e.preventDefault();
              }}
            >
              Delete / Eliminar
            </button>
          </form>
          {reveal?.id === i.id && (
            <p role="status">
              {reveal.value} <button onClick={() => show(null)}>Hide / Ocultar</button>
            </p>
          )}
        </section>
      ))}
    </>
  );
}
