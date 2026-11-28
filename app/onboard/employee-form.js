'use client';
import { useRef, useState, useEffect } from 'react';
export default function Onboard() {
  const token = useRef(null),
    lock = useRef(false);
  const [fields, setFields] = useState(null),
    [state, set] = useState('loading');
  useEffect(() => {
    let active = true;
    const hash = new URLSearchParams(location.hash.slice(1));
    if (hash.has('token')) token.current = hash.get('token');
    history.replaceState(null, '', location.pathname);
    (async () => {
      try {
        if (!/^[\w-]{43}$/.test(token.current || '')) throw Error();
        const r = await fetch('/api/onboarding/employee', {
          headers: { Authorization: `Bearer ${token.current}` },
          cache: 'no-store',
        });
        if (!r.ok) throw Error();
        const d = await r.json();
        if (active) {
          setFields(d.fields);
          set('ready');
        }
      } catch {
        if (active) set('invalid');
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  async function submit(e) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true;
    set('saving');
    const f = e.currentTarget;
    try {
      const r = await fetch('/api/onboarding/employee', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token.current}` },
        body: JSON.stringify({ values: Object.fromEntries(new FormData(f)) }),
        cache: 'no-store',
      });
      if (!r.ok) throw Error();
      f.reset();
      token.current = null;
      setFields(null);
      set('saved');
    } catch {
      set('error');
    } finally {
      lock.current = false;
    }
  }
  return (
    <main className="public-main">
      <div className="public-card">
        <h1>Private employee form / Formulario privado</h1>
        <p>
          Only the requested fields are collected. Values are encrypted and kept until no longer required for
          employment or legal records. / Solo se recogen los campos solicitados. Se cifran y se conservan
          mientras sean necesarios para fines laborales o legales.
        </p>
        <p role="status">
          {
            {
              loading: 'Loading / Cargando',
              invalid:
                'Link expired or unavailable. Ask for a new link. / Enlace vencido o no disponible. Solicita otro enlace.',
              saved:
                'Received securely. You may close this page. / Recibido de forma segura. Puedes cerrar esta página.',
              error:
                'Not confirmed. Check the fields or ask the owner. / No se confirmó. Revisa los datos o consulta al propietario.',
            }[state]
          }
        </p>
        {fields && (
          <form className="public-form" onSubmit={submit} autoComplete="off">
            {fields.map((f) => (
              <label key={f.key}>
                {f.label.en} / {f.label.es}
                <input type="password" name={f.key} required autoComplete="off" maxLength={80} />
              </label>
            ))}
            <button className="btn dark" disabled={state === 'saving'}>
              Submit once / Enviar una vez
            </button>
          </form>
        )}
        <a href="/privacy">Privacy / Privacidad</a>
      </div>
    </main>
  );
}
