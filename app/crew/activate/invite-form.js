'use client';
import { useEffect, useRef, useState } from 'react';
export default function Activate() {
  const token = useRef('');
  const [msg, set] = useState('');
  useEffect(() => {
    const v = new URLSearchParams(location.hash.slice(1)).get('invite');
    if (v) token.current = v;
    history.replaceState(null, '', location.pathname);
  }, []);
  async function activate() {
    try {
      const r = await fetch('/api/crew/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token.current }),
      });
      if (!r.ok) throw Error();
      location.replace('/crew/scan');
    } catch {
      set('Invitation unavailable. Contact the owner. / Invitación no disponible. Contacta al propietario.');
    }
  }
  return (
    <main className="public-main">
      <h1>Crew invitation / Invitación al equipo</h1>
      <button className="btn dark" onClick={activate}>
        Accept invitation / Aceptar invitación
      </button>
      <p role="status">{msg}</p>
    </main>
  );
}
