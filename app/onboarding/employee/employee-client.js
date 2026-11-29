'use client';

import { useEffect, useState } from 'react';
import PublicHeader from '../../public/header';

const COPY = {
  en: {
    kicker: 'SECURE CREW ONBOARDING',
    title: 'Direct deposit & tax details',
    intro: 'Your employer sent you this one-time secure link. Values entered here are encrypted directly into the onboarding vault and cannot be read after submission.',
    loading: 'Checking your one-time link…',
    invalid: 'This onboarding link is missing, expired, or has already been used. Ask your supervisor for a fresh link.',
    submit: 'Encrypt & submit',
    submitting: 'Encrypting…',
    doneTitle: 'Submitted securely',
    doneBody: 'Thank you. Your information has been encrypted and saved, and this one-time link is now closed.',
    error: 'Please check the highlighted fields and try again.',
  },
  es: {
    kicker: 'INCORPORACIÓN SEGURA DEL EQUIPO',
    title: 'Depósito directo y datos fiscales',
    intro: 'Tu empleador te envió este enlace seguro de un solo uso. Los datos ingresados se cifran directamente y no pueden leerse después del envío.',
    loading: 'Verificando tu enlace de un solo uso…',
    invalid: 'Este enlace falta, venció o ya fue utilizado. Pide un enlace nuevo a tu supervisor.',
    submit: 'Cifrar y enviar',
    submitting: 'Cifrando…',
    doneTitle: 'Enviado de forma segura',
    doneBody: 'Gracias. Tu información fue cifrada y guardada, y este enlace único quedó cerrado.',
    error: 'Revisa los campos indicados e inténtalo de nuevo.',
  },
};

export default function EmployeeOnboardingClient({ token, initialLang = 'en' }) {
  const [lang, setLang] = useState(initialLang === 'es' ? 'es' : 'en');
  const [state, setState] = useState(token ? 'loading' : 'invalid');
  const [fields, setFields] = useState([]);
  const [values, setValues] = useState({});
  const [fieldErrors, setFieldErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const t = COPY[lang];

  useEffect(() => {
    if (!token) {
      setState('invalid');
      return;
    }
    let cancelled = false;
    fetch(`/api/onboarding/employee?token=${encodeURIComponent(token)}`)
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (cancelled) return;
        if (ok && d?.ok && Array.isArray(d.fields)) {
          setFields(d.fields);
          setState('ready');
        } else {
          setState('invalid');
        }
      })
      .catch(() => {
        if (!cancelled) setState('invalid');
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function submit(e) {
    e.preventDefault();
    if (busy || state !== 'ready') return;
    setBusy(true);
    setFieldErrors({});
    try {
      const res = await fetch('/api/onboarding/employee', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, values }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setState('done');
      } else if (data?.fields) {
        setFieldErrors(data.fields);
      } else {
        setFieldErrors({ _form: t.error });
      }
    } catch {
      setFieldErrors({ _form: t.error });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="public-page" lang={lang}>
      <PublicHeader lang={lang} onLanguageChange={setLang} />
      <main className="public-main">
        <div className="public-card">
          <div className="mini-label">{t.kicker}</div>
          <h1>{state === 'done' ? t.doneTitle : t.title}</h1>
          {state === 'loading' && <p className="public-intro">{t.loading}</p>}
          {state === 'invalid' && <div className="inline-notice" role="status"><p>{t.invalid}</p></div>}
          {state === 'done' && <div className="inline-notice" role="status"><p>{t.doneBody}</p></div>}
          {state === 'ready' && (
            <>
              <p className="public-intro">{t.intro}</p>
              <form className="public-form" onSubmit={submit} autoComplete="off">
                {fields.map((f) => (
                  <label key={f.key}>
                    {f.label?.[lang] || f.label?.en || f.key}
                    <input
                      type="password"
                      required
                      autoComplete="off"
                      value={values[f.key] || ''}
                      onChange={(ev) => setValues((prev) => ({ ...prev, [f.key]: ev.target.value }))}
                    />
                    {fieldErrors[f.key] && <small className="form-error">{t.error}</small>}
                  </label>
                ))}
                {fieldErrors._form && <p className="form-error" role="alert">{fieldErrors._form}</p>}
                <button className="btn dark" type="submit" disabled={busy}>
                  {busy ? t.submitting : t.submit}
                </button>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
