'use client';
import { useState } from 'react';
export default function SecurityForm({ factor, org }) {
  const [id, setId] = useState(factor),
    [qr, setQR] = useState(''),
    [busy, setBusy] = useState(false),
    [msg, set] = useState('');
  async function perform(e) {
    e.preventDefault();
    setBusy(true);
    const f = e.currentTarget;
    const code = new FormData(f).get('code');
    f.reset();
    try {
      const r = await fetch('/api/owner/security', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-lcj-organization': org },
        body: JSON.stringify(id ? { action: 'verify', id, code } : { action: 'enroll' }),
      });
      if (!r.ok) throw Error();
      const d = await r.json();
      if (!id) {
        setId(d.id);
        setQR(d.qr);
      } else {
        setQR('');
        location.replace('/owner/onboarding?org=' + org);
      }
    } catch {
      set('Verification unavailable. Try again. / Verificación no disponible. Intenta otra vez.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="public-form" onSubmit={perform}>
      {qr && (
        <img
          width="200"
          height="200"
          src={qr}
          alt="Scan in your authenticator / Escanea con tu autenticador"
        />
      )}
      {id && (
        <label>
          Six-digit code / Código de seis dígitos
          <input name="code" inputMode="numeric" pattern="[0-9]{6}" required autoComplete="one-time-code" />
        </label>
      )}
      <button className="btn dark" disabled={busy}>
        {id ? 'Verify / Verificar' : 'Set up authenticator / Configurar autenticador'}
      </button>
      <p role="status">{msg}</p>
    </form>
  );
}
