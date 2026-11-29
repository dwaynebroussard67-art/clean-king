'use client';
import { useEffect, useRef, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
export default function HiringInvites({ url, publishableKey, origin, es }) {
  const db = useRef(null),
    lock = useRef(false);
  const [signed, setSigned] = useState(false),
    [invite, setInvite] = useState(null),
    [rows, setRows] = useState([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(
    () => () => {
      db.current?.auth.signOut({ scope: 'local' }).catch(() => {});
    },
    [],
  );
  async function act(task) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch {
      setError(
        es
          ? 'No se pudo completar. Comprueba tu acceso y que las solicitudes estén abiertas.'
          : 'Could not complete that request. Check your employee access and that Careers is open.',
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function list() {
    const r = await db.current.rpc('hiring_my_invitations', { p_origin: origin });
    if (r.error || !Array.isArray(r.data)) throw Error();
    setRows(r.data);
  }
  async function revoke(id) {
    const r = await db.current.rpc('hiring_revoke_invite', { p_id: id });
    if (r.error || !r.data) throw Error();
    if (invite?.id === id) setInvite(null);
    await list();
  }
  function login(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    e.currentTarget.reset();
    act(async () => {
      db.current ??= createClient(url, publishableKey, {
        auth: {
          storageKey: 'lcj-referral-memory',
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });
      const r = await db.current.auth.signInWithPassword({
        email: f.get('email').trim(),
        password: f.get('password'),
      });
      if (r.error) throw Error();
      try {
        await list();
        setSigned(true);
      } catch {
        await db.current.auth.signOut({ scope: 'local' });
        throw Error();
      }
    });
  }
  function issue() {
    act(async () => {
      const hex = (a) => Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
      const code = hex(crypto.getRandomValues(new Uint8Array(32))),
        digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
      const r = await db.current.rpc('hiring_employee_invite', {
        p_origin: origin,
        p_hash: hex(new Uint8Array(digest)),
      });
      if (r.error || !r.data?.id) throw Error();
      setRows((old) => [r.data, ...old]);
      setInvite({ ...r.data, code, link: `${origin}/apply${es ? '?lang=es' : ''}#ref=${code}` });
    });
  }
  return (
    <>
      <p>
        {es
          ? 'Solo empleados aprobados pueden crear invitaciones. No necesitas un código para solicitar empleo.'
          : 'Only approved employees can create invitations. Applicants do not need a code.'}
      </p>
      {!signed ? (
        <form className="public-form" method="dialog" onSubmit={login}>
          <label>
            {es ? 'Correo de trabajo' : 'Work email'}
            <input type="email" name="email" required autoComplete="username" />
          </label>
          <label>
            {es ? 'Contraseña' : 'Password'}
            <input type="password" name="password" required autoComplete="current-password" />
          </label>
          <button disabled={busy} className="btn dark">
            {es ? 'Iniciar sesión' : 'Employee sign in'}
          </button>
        </form>
      ) : (
        <div className="public-form">
          <button className="btn dark" disabled={busy} onClick={issue}>
            {es ? 'Crear invitación' : 'Create invitation'}
          </button>
          {invite && (
            <>
              <p>
                {es
                  ? 'Copia este enlace ahora. Sirve una vez y vence en siete días.'
                  : 'Copy this link now. It can be used once and expires in seven days.'}
              </p>
              <label>
                {es ? 'Enlace privado' : 'Private invitation link'}
                <input readOnly value={invite.link} onFocus={(e) => e.target.select()} />
              </label>
              <label>
                {es ? 'Código manual' : 'Manual code'}
                <input readOnly value={invite.code} onFocus={(e) => e.target.select()} />
              </label>
            </>
          )}
          {rows.length > 0 && (
            <section>
              <h2>{es ? 'Invitaciones vigentes' : 'Unused invitations'}</h2>
              <ul>
                {rows.map((i, n) => (
                  <li key={i.id}>
                    {es ? 'Vence' : 'Expires'} {new Date(i.expires).toLocaleString(es ? 'es' : 'en-US')}{' '}
                    <button
                      type="button"
                      className="btn light"
                      aria-label={`${es ? 'Revocar invitación' : 'Revoke invitation'} ${n + 1}`}
                      disabled={busy}
                      onClick={() => act(() => revoke(i.id))}
                    >
                      {es ? 'Revocar' : 'Revoke'}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <button
            className="btn light"
            disabled={busy}
            onClick={() =>
              act(async () => {
                try {
                  await db.current.auth.signOut({ scope: 'local' });
                } finally {
                  setInvite(null);
                  setSigned(false);
                  db.current = null;
                }
              })
            }
          >
            {es ? 'Salir' : 'Sign out'}
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
