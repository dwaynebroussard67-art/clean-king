'use client';

import { useState } from 'react';

export default function OnboardingClient() {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  async function confirmProposed() {
    if (busy) return;
    setBusy(true);
    setStatus('');
    try {
      const res = await fetch('/api/owner/onboarding/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && typeof data?.confirmed === 'number') {
        setStatus(`Confirmed ${data.confirmed} proposed field${data.confirmed === 1 ? '' : 's'}.`);
      } else {
        setStatus('Could not confirm proposed fields right now.');
      }
    } catch {
      setStatus('Network error while confirming proposed fields.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="onboarding-actions">
      <button type="button" className="btn dark" disabled={busy} onClick={confirmProposed}>
        {busy ? 'Confirming…' : 'Confirm proposed values'}
      </button>
      {status && <p className="inline-notice" role="status" style={{ marginTop: '0.75rem' }}>{status}</p>}
    </div>
  );
}
