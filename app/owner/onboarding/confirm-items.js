'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Bi from '../bi';
export default function ConfirmItems({ org, items }) {
  const [state, set] = useState(''),
    router = useRouter();
  if (!items.length)
    return (
      <p>
        <Bi en="No proposed fields" es="Sin campos propuestos" />
      </p>
    );
  async function confirm() {
    set('saving');
    try {
      const r = await fetch('/api/owner/onboarding/confirm', {
        method: 'POST',
        headers: { 'x-lcj-organization': org, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fieldKeys: [...new Set(items.map((x) => x.field_key))] }),
      });
      if (!r.ok) throw Error();
      router.refresh();
      set('saved');
    } catch {
      set('error');
    }
  }
  return (
    <>
      <ul>
        {items.map((i) => (
          <li key={i.subject_key + ':' + i.field_key}>
            {i.label.en} / {i.label.es}: {String(i.value)}
          </li>
        ))}
      </ul>
      <button className="btn dark" disabled={state === 'saving'} onClick={confirm}>
        <Bi en="Confirm reviewed fields" es="Confirmar campos revisados" />
      </button>
      <p role="status">
        {state === 'error'
          ? 'Not confirmed / Sin confirmar'
          : state === 'saved'
            ? 'Confirmed / Confirmados'
            : ''}
      </p>
    </>
  );
}
