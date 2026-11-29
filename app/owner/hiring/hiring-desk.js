'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import ApplicationSummary from '../../public/application-summary';

// A dedicated, read-only reviewer session. No service key, cookies, localStorage or application
// data in URLs. Leaving or refreshing the desk requires a new sign-in.
export default function HiringDesk(props) {
  const [epoch, setEpoch] = useState(0);
  const reset = useCallback(() => setEpoch(n => n + 1), []);
  return <DeskSession key={epoch} {...props} reset={reset} />;
}

function DeskSession({ origin, url, publishableKey, reset }) {
  const client = useRef(null), lock = useRef(false);
  const [step, setStep] = useState('login'), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [factorId, setFactorId] = useState(''), [rows, setRows] = useState([]), [hasMore, setHasMore] = useState(false);
  const signedIn = step !== 'login';
  useEffect(() => {
    if (!signedIn) return;
    const timer = setTimeout(reset, 15 * 60 * 1000);
    const restored = event => { if (event.persisted) reset(); };
    window.addEventListener('pagehide', reset);
    window.addEventListener('pageshow', restored);
    return () => { clearTimeout(timer); window.removeEventListener('pagehide', reset); window.removeEventListener('pageshow', restored); };
  }, [signedIn, reset]);
  useEffect(() => () => {
    const previous = client.current;
    client.current = null;
    previous?.auth.signOut({ scope: 'local' }).catch(() => {});
  }, []);

  function db() {
    return client.current ??= createClient(url, publishableKey, {
      auth: { storageKey: 'lcj-hiring-memory', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (resource, options) => fetch(resource, { ...options, cache: 'no-store' }) },
    });
  }
  async function run(task) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await task(); }
    catch { setRows([]); setHasMore(false); setError('Could not complete the request. Check your sign-in and approved device, then try again.'); }
    finally { lock.current = false; setBusy(false); }
  }
  async function readPage(before = null) {
    const { data, error } = await db().rpc('read_hiring_applications', {
      p_origin: origin, p_before_time: before?.created_at ?? null, p_before_id: before?.id ?? null,
    });
    if (error || !Array.isArray(data)) throw Error();
    setRows(data.slice(0, 25)); setHasMore(data.length > 25); setStep('inbox');
  }
  async function checkAccess() {
    const { data, error } = await db().rpc('hiring_reviewer_access', { p_origin: origin });
    if (error) throw Error();
    if (data?.step === 'ready') return readPage();
    if (data?.step === 'verify' && data.factorId) { setFactorId(data.factorId); setStep('verify'); return; }
    if (data?.step === 'enroll') {
      const factors = await db().auth.mfa.listFactors();
      if (factors.error) throw Error();
      const keys = factors.data.webauthn;
      setFactorId(keys.length === 1 ? keys[0].id : '');
      setStep(keys.length ? 'pending' : 'enroll'); return;
    }
    setStep(data?.step === 'pending' ? 'pending' : 'denied');
  }
  function signIn(event) {
    event.preventDefault();
    const form = event.currentTarget, fields = new FormData(form);
    form.elements.password.value = '';
    run(async () => {
      const result = await db().auth.signInWithPassword({ email: String(fields.get('email')).trim(), password: String(fields.get('password')) });
      if (result.error) throw Error();
      setStep('checking'); await checkAccess();
    });
  }
  async function useKey() {
    const webauthn = { rpId: new URL(origin).hostname, rpOrigins: [origin] };
    const result = step === 'enroll'
      ? await db().auth.mfa.webauthn.register({ friendlyName: 'LCJ hiring', webauthn }, { authenticatorSelection: { userVerification: 'required' } })
      : await db().auth.mfa.webauthn.authenticate({ factorId, webauthn }, { userVerification: 'required' });
    if (result.error) throw Error();
    await checkAccess();
  }

  return <div className="hiring-controls" aria-busy={busy}>
    {step === 'login' && <><p className="public-intro">Sign in with your approved business account and security key or passkey. This inbox is separate from the example workspace.</p>
      <form className="public-form" method="dialog" onSubmit={signIn}>
        <label>Business email<input name="email" type="email" autoComplete="username" maxLength={254} required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" maxLength={256} required /></label>
        <button className="btn dark" disabled={busy}>Continue to device verification</button>
      </form></>}
    {step === 'enroll' && <p>Register your device with the site administrator. Registration alone does not grant access to any application.</p>}
    {step === 'verify' && <p>Verify with the device approved for this hiring inbox.</p>}
    {['enroll','verify'].includes(step) && <button className="btn dark" type="button" disabled={busy} onClick={() => run(useKey)}>{step === 'enroll' ? 'Register device' : 'Verify device'}</button>}
    {step === 'pending' && <p className="inline-notice">This device is waiting for administrator approval or renewal. No applications are displayed.{factorId && <> Confirm this device ID privately with your administrator: <code>{factorId}</code>.</>}</p>}
    {step === 'denied' && <p className="inline-notice">This account is not approved for this inbox.</p>}
    {['pending','checking'].includes(step) && <button className="btn light" type="button" disabled={busy} onClick={() => run(checkAccess)}>Check access</button>}
    {step === 'inbox' && <section aria-label="Received applications"><p className="public-intro">Applications for owner review, newest first. Nothing here hires someone or sends a message.</p>
      <button className="btn light" type="button" disabled={busy} onClick={() => run(() => readPage())}>Show newest</button>
      {!rows.length && !error && <p role="status">No applications to show.</p>}
      {rows.map(row => <details className="hiring-entry" key={row.id}>
        <summary><b>{row.details.firstName}</b> · {row.details.area}<small>Received {new Date(row.created_at).toLocaleString()} · {row.form_language === 'es' ? 'Spanish' : 'English'}</small></summary>
        <div className="application-review"><ApplicationSummary data={row.details} />{row.details.referringEmployee && <p>Verified referral · Employee ID: {row.details.referringEmployee}</p>}</div>
      </details>)}
      {hasMore && <button className="btn light" type="button" disabled={busy} onClick={() => run(() => readPage(rows.at(-1)))}>Older applications</button>}
    </section>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {signedIn && <button className="btn light" type="button" onClick={reset}>Sign out</button>}
  </div>;
}
