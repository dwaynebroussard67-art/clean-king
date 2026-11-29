'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { MODELS, initialOptions } from '../../../lib/bubbles.mjs';
import OwnerChat from './owner-chat';
import './settings.css';

const messages = {
  sign_in: 'Sign in again to continue.',
  not_authorized: 'This account is not the approved owner of this site.',
  factor_required: 'Verify an enrolled authenticator or security key first.',
  setup:
    'The dashboard could not reach its protected storage. Ask the administrator to check the operations database migration and site binding.',
  check_failed: 'Could not contact the provider to check this key. Nothing was changed.',
  key_rejected:
    'The provider did not confirm access to that model. Check the provider, key and model. Nothing was saved.',
  key_required: 'Enter a provider key when creating a connection or changing the provider or model.',
  conflict: 'The settings changed in another session. Reload settings before saving.',
  private_input: 'Do not put keys or personal identifiers in assistant instructions.',
  invalid: 'Check the settings and limits.',
  vault_unavailable: 'Encrypted key storage is unavailable. Contact the site administrator.',
};
const fail = (code) => {
  throw new Error(messages[code] || 'The request could not be completed. Try again.');
};

export default function Dashboard(props) {
  const [epoch, setEpoch] = useState(0);
  const reset = useCallback(() => setEpoch((n) => n + 1), []);
  return <Session key={epoch} {...props} reset={reset} />;
}
function Session({ url, publishableKey, origin, startInSettings, operationsEnabled, reset }) {
  const db = useRef(null),
    lock = useRef(false);
  const [token, setToken] = useState(''),
    [step, setStep] = useState('login'),
    [factors, setFactors] = useState([]),
    [factor, setFactor] = useState('');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [status, setStatus] = useState(null),
    [tab, setTab] = useState(startInSettings ? 'settings' : 'chat');
  const [tools, setTools] = useState(false);
  const signed = step !== 'login';
  useEffect(() => {
    if (!signed) return;
    const timer = setTimeout(reset, 15 * 60 * 1000);
    window.addEventListener('pagehide', reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', reset);
    };
  }, [signed, reset]);
  useEffect(
    () => () => {
      db.current?.auth.signOut({ scope: 'local' }).catch(() => {});
    },
    [],
  );
  function client() {
    return (db.current ??= createClient(url, publishableKey, {
      auth: {
        storageKey: 'lcj-bubbles-memory',
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
    }));
  }
  async function run(task) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(
        e instanceof Error && Object.values(messages).includes(e.message)
          ? e.message
          : 'Could not verify or complete the request. Check your account and try again.',
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function settingsCall(body, bearer = token) {
    const r = await fetch('/api/owner/bubbles/settings', {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      mode: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(16000),
    });
    const v = await r.json();
    if (!r.ok) {
      if (
        r.status === 401 ||
        (r.status === 403 && ['factor_required', 'not_authorized'].includes(v?.error))
      ) {
        setStatus(null);
        setToken('');
        setStep('login');
      }
      fail(v.error);
    }
    return v;
  }
  async function enter(bearer) {
    const v = await settingsCall({ action: 'status' }, bearer);
    setToken(bearer);
    setStatus(v);
    setStep('ready');
    if (!v.version) setTab('settings');
  }
  async function check() {
    const c = client(),
      a = await c.rpc('bubbles_owner_access', { p_origin: origin });
    if (a.error) fail('setup');
    if (a.data?.step === 'ready') {
      const s = await c.auth.getSession();
      if (!s.data.session?.access_token) fail('sign_in');
      return enter(s.data.session.access_token);
    }
    if (a.data?.step !== 'factor') fail('not_authorized');
    const f = await c.auth.mfa.listFactors();
    if (f.error) fail('factor_required');
    const verified = [...(f.data.totp || []), ...(f.data.webauthn || [])];
    setFactors(verified);
    setFactor(verified[0]?.id || '');
    setStep('factor');
  }
  function login(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    e.currentTarget.reset();
    run(async () => {
      const r = await client().auth.signInWithPassword({
        email: String(f.get('email')).trim(),
        password: f.get('password'),
      });
      if (r.error) fail('sign_in');
      setStep('checking');
      await check();
    });
  }
  function verify(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    e.currentTarget.reset();
    run(async () => {
      const c = client(),
        device = factors.find((x) => x.id === factor);
      if (!device) fail('factor_required');
      const verify =
        device.factor_type === 'webauthn'
          ? await c.auth.mfa.webauthn.authenticate(
              { factorId: factor, webauthn: { rpId: new URL(origin).hostname, rpOrigins: [origin] } },
              { userVerification: 'required' },
            )
          : await c.auth.mfa.challengeAndVerify({ factorId: factor, code: f.get('code') });
      if (verify.error) fail('factor_required');
      await check();
    });
  }
  return (
    <div className="public-card bub-panel">
      {step === 'login' && (
        <>
          <h2>Owner sign-in</h2>
          <p>Use the approved operations account, not an employee invitation or a hiring-only login.</p>
          <form method="dialog" className="public-form" onSubmit={login}>
            <label>
              Owner email
              <input name="email" type="email" required autoComplete="username" />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                required
                maxLength={256}
                autoComplete="current-password"
              />
            </label>
            <button className="btn dark" disabled={busy}>
              Continue to verification
            </button>
          </form>
          <button type="button" disabled={busy} className="btn light" onClick={() => run(() => enter(''))}>
            Use my verified operations session
          </button>
        </>
      )}
      {step === 'checking' && (
        <button className="btn light" disabled={busy} onClick={() => run(check)}>
          Check owner access
        </button>
      )}
      {step === 'factor' &&
        (factors.length ? (
          <form method="dialog" className="public-form" onSubmit={verify}>
            <h2>Verify your device</h2>
            <label>
              Enrolled factor
              <select value={factor} onChange={(e) => setFactor(e.target.value)}>
                {factors.map((x, i) => (
                  <option key={x.id} value={x.id}>
                    {x.friendly_name || x.factor_type} · {i + 1}
                  </option>
                ))}
              </select>
            </label>
            {factors.find((x) => x.id === factor)?.factor_type === 'totp' && (
              <label>
                Six-digit code
                <input
                  name="code"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  autoComplete="one-time-code"
                  required
                />
              </label>
            )}
            <button disabled={busy} className="btn dark">
              Verify device
            </button>
          </form>
        ) : (
          <p>
            No verified factor is available. Arrange enrollment with the site administrator, or use the{' '}
            <a href="/owner/security">operations authenticator setup</a>. An email or password alone cannot
            unlock Bubbles.
          </p>
        ))}
      {status && step === 'ready' && (
        <>
          <nav className="as-actions" aria-label="Dashboard views">
            <button className="btn light" aria-pressed={tab === 'chat'} onClick={() => setTab('chat')}>
              Private chat
            </button>
            <button
              className="btn light"
              aria-pressed={tab === 'settings'}
              onClick={() => setTab('settings')}
            >
              Connection & settings
            </button>
          </nav>
          <div hidden={tab !== 'chat'}>
            <h2>Private chat</h2>
            {operationsEnabled && (
              <label className="consent">
                <input type="checkbox" checked={tools} onChange={(e) => setTools(e.target.checked)} />
                Show manual operations tools. Records shown by these controls are not conversation history and
                are not sent to the model.
              </label>
            )}
            <OwnerChat
              interactiveActions={operationsEnabled && tools}
              authToken={token}
              signInPath="/owner/assistant"
              onSettings={() => setTab('settings')}
              enabled={!!status.version && status.ownerOn && status.vaultReady && status.ownerLimit > 0}
              personaName="Bubbles"
              ownerName="Andy"
            />
          </div>
          {tab === 'settings' && (
            <Connection
              key={status.version}
              status={status}
              call={settingsCall}
              reload={async () => setStatus(await settingsCall({ action: 'status' }))}
            />
          )}
        </>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {signed && (
        <button className="btn light" type="button" onClick={reset}>
          {token || db.current ? 'Sign out of Bubbles' : 'Lock dashboard'}
        </button>
      )}
    </div>
  );
}
function Connection({ status, call, reload }) {
  const [opts, setOpts] = useState(() =>
    Object.fromEntries(Object.keys(initialOptions).map((k) => [k, status[k] ?? initialOptions[k]])),
  );
  const [key, setKey] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [confirm, setConfirm] = useState(false);
  const lock = useRef(false);
  const field = (k, v) => setOpts((o) => ({ ...o, [k]: v }));
  async function change(remove = false) {
    if (lock.current) return;
    lock.current = true;
    setError('');
    setBusy(true);
    const value = key;
    setKey('');
    try {
      await call(
        remove
          ? { action: 'remove', version: status.version }
          : { action: 'save', version: status.version, options: opts, apiKey: value },
      );
      await reload();
    } catch (e) {
      setError(
        Object.values(messages).includes(e.message)
          ? e.message
          : 'Could not confirm the saved settings. Reload to check.',
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section>
      <h2>Connection & settings</h2>
      <p role="status">
        {status.version
          ? `Saved connection: ${status.provider === 'openai' ? 'OpenAI' : 'Anthropic'} · ${status.model} · key ending ${status.lastFour}.`
          : 'No provider key is saved. Both AI chats are offline.'}
      </p>
      <p>
        Saving a new key checks model access and encrypts the key on the server. A saved connection is not a
        chat test: send a question in Private chat to verify a reply.
      </p>
      {!!status.version && !status.keyVersionReady && (
        <p role="alert">
          The encryption key version for this connection is unavailable. Restore the prior version securely or
          re-enter the provider key.
        </p>
      )}
      {!status.vaultReady && (
        <p role="alert">
          Secure key storage is not configured. The administrator must configure the server encryption key
          before saving.
        </p>
      )}
      <form
        method="dialog"
        className="public-form"
        onSubmit={(e) => {
          e.preventDefault();
          change();
        }}
      >
        <fieldset disabled={busy || !status.vaultReady}>
          <legend>Model connection</legend>
          <label>
            Provider
            <select
              value={opts.provider}
              onChange={(e) => {
                const provider = e.target.value;
                setOpts((o) => ({ ...o, provider, model: MODELS[provider][0] }));
                setKey('');
              }}
            >
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
            </select>
          </label>
          <label>
            Model
            <select value={opts.model} onChange={(e) => field('model', e.target.value)}>
              {MODELS[opts.provider].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            Provider API key
            <input
              type="password"
              maxLength={512}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              autoComplete="new-password"
              required={
                !status.version ||
                !status.keyVersionReady ||
                opts.model !== status.model ||
                opts.provider !== status.provider
              }
              placeholder={status.version ? 'Leave blank to keep the saved key' : ''}
            />
          </label>
          <small>
            Use a restricted provider key. Never enter a Supabase key, Turnstile secret or employee
            invitation.
          </small>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>Audience and guidance</legend>
          <label className="consent">
            <input
              type="checkbox"
              checked={opts.publicOn}
              onChange={(e) => field('publicOn', e.target.checked)}
            />
            Enable AI for site visitors
          </label>
          <label>
            Public guidance
            <textarea
              maxLength={600}
              value={opts.publicNotes}
              onChange={(e) => field('publicNotes', e.target.value)}
              placeholder="Only information you approve for every visitor"
            />
          </label>
          <label className="consent">
            <input
              type="checkbox"
              checked={opts.ownerOn}
              onChange={(e) => field('ownerOn', e.target.checked)}
            />
            Enable private owner chat
          </label>
          <label>
            Private instructions
            <textarea
              maxLength={800}
              value={opts.ownerNotes}
              onChange={(e) => field('ownerNotes', e.target.value)}
            />
          </label>
          <label className="consent">
            <input
              type="checkbox"
              checked={opts.includeCounts}
              onChange={(e) => field('includeCounts', e.target.checked)}
            />
            Share operations inbox counts in private chat only (not Andy’s Careers records)
          </label>
          <label>
            Reply tone
            <select value={opts.tone} onChange={(e) => field('tone', e.target.value)}>
              {['friendly', 'concise', 'professional'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>Separate monthly request limits</legend>
          <p>
            Each AI attempt reserves one turn, including provider failures. Visitors cannot use the private
            allowance. Set billing limits at your AI provider as well.
          </p>
          {[
            ['publicLimit', 'Public turns'],
            ['ownerLimit', 'Private turns'],
          ].map(([k, label]) => (
            <label key={k}>
              {label}
              <input
                type="number"
                min={0}
                max={1000}
                step={1}
                required
                value={opts[k]}
                onChange={(e) => field(k, e.target.value === '' ? '' : Number(e.target.value))}
              />
            </label>
          ))}
        </fieldset>
        <button className="btn dark" disabled={busy || !status.vaultReady}>
          {busy ? 'Saving…' : 'Save connection & settings'}
        </button>
      </form>
      <div className="as-actions">
        <button
          className="btn light"
          disabled={busy}
          onClick={() => reload().catch(() => setError('Could not reload settings.'))}
        >
          Reload settings
        </button>
        {!!status.version && (
          <button
            className="btn light"
            disabled={busy}
            onClick={() => (confirm ? change(true) : setConfirm(true))}
          >
            {confirm ? 'Confirm removal and stop both AI chats' : 'Remove provider connection'}
          </button>
        )}
        {confirm && (
          <button className="btn light" disabled={busy} onClick={() => setConfirm(false)}>
            Cancel
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
