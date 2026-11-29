import Link from 'next/link';
import { redirect } from 'next/navigation';
import PublicHeader from '../../../public/header';
import { secretKeyValid } from '../../../../lib/server/secret-box.mjs';
import { keyringFromEnv } from '../../../../lib/server/envelope-vault.mjs';
import { getAuthorizedAssistantContext } from '../../../../lib/server/owner-assistant-access.js';
import { removeAssistantSecret, saveAssistantSecret, saveAssistantSettings } from './actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Assistant settings', robots: { index: false, follow: false } };

const messages = {
  saved: 'Settings saved.',
  conflict: 'Settings changed in another session. Reload the latest settings before saving.',
  invalid: 'Check the settings and try again.',
  'secret-saved': 'Provider key saved. It will not be shown again.',
  'secret-removed': 'Provider key removed.',
  'secret-invalid': 'The key could not be saved. Check its format and length and try again.',
  'secret-unset': 'No provider key was removed.',
  'encryption-not-ready': 'Encrypted key storage is not configured. Contact the site administrator.',
};

export default async function AssistantSettingsPage({ searchParams }) {
  const context = await getAuthorizedAssistantContext();
  if (!context) redirect('/owner/login');
  const params = await searchParams;
  const [{ settings, version }, secrets] = await Promise.all([
    context.store.load(),
    context.store.secretStatus(),
  ]);
  const encryptionReady = secretKeyValid(process.env.ASSISTANT_SECRET_KEY) || !!keyringFromEnv();
  const unreadable = { anthropic: false, custom: false };
  if (secretKeyValid(process.env.ASSISTANT_SECRET_KEY)) {
    for (const name of ['anthropic', 'custom']) {
      if (!secrets[name].set) continue;
      try {
        await context.store.getSecretPlain(name);
      } catch (error) {
        if (error?.message === 'secret_decrypt_failed') unreadable[name] = true;
      }
    }
  }

  return (
    <div className="public-page">
      <PublicHeader showLanguageSwitch={false} />
      <main className="owner-main assistant-owner">
        <Link className="back-link" href="/owner/assistant">← Assistant</Link>
        <div className="mini-label">OWNER SETTINGS</div>
        <h1>Assistant settings</h1>
        <p className="public-intro">Changes apply to the next request.</p>
        {messages[params?.state] && <p className="inline-notice" role="status">{messages[params.state]}</p>}
        {params?.state === 'conflict' && <p><Link className="btn light" href="/owner/assistant/settings">Reload latest</Link></p>}

        <form action={saveAssistantSettings} className="settings-form">
          <input type="hidden" name="expectedVersion" value={version} />
          <fieldset>
            <legend>Master switch</legend>
            <label><input type="checkbox" name="enabled" defaultChecked={settings.enabled} /> Enable owner assistant</label>
          </fieldset>

          <fieldset>
            <legend>Persona</legend>
            <label>Assistant name<input name="personaName" maxLength={40} defaultValue={settings.persona.name} required /></label>
            <label>Owner name<input name="ownerName" maxLength={60} defaultValue={settings.persona.ownerName} required /></label>
            <label>Tone<select name="tone" defaultValue={settings.persona.tone}><option value="friendly">Friendly</option><option value="bubbly">Bubbly</option><option value="professional">Professional</option><option value="concise">Concise</option></select></label>
            <label>Emoji<select name="emoji" defaultValue={settings.persona.emoji}><option value="none">None</option><option value="light">Light</option><option value="lots">A few</option></select></label>
            <label>Reply length<select name="length" defaultValue={settings.persona.length}><option value="short">Short</option><option value="normal">Normal</option><option value="detailed">Detailed</option></select></label>
          </fieldset>

          <fieldset>
            <legend>Voice</legend>
            <label><input type="checkbox" name="speakReplies" defaultChecked={settings.voice.speakReplies} /> Speak replies when supported</label>
            <label>Rate<input type="number" name="rate" min="0.5" max="2" step="0.1" defaultValue={settings.voice.rate} /></label>
            <label>Pitch<input type="number" name="pitch" min="0" max="2" step="0.1" defaultValue={settings.voice.pitch} /></label>
            <label>Voice name<input name="voiceName" maxLength={100} defaultValue={settings.voice.voiceName ?? ''} /></label>
          </fieldset>

          <fieldset>
            <legend>What the assistant can see</legend>
            <p>Counts only. No names, phones or documents are ever sent.</p>
            <label><input type="checkbox" name="counts" defaultChecked={settings.capabilities.counts} /> Application and quote counts</label>
            <label><input type="checkbox" name="emailHealth" defaultChecked={settings.capabilities.emailHealth} /> Email queue health counts</label>
          </fieldset>

          <fieldset>
            <legend>Provider</legend>
            <label>Active provider<select name="active" defaultValue={settings.provider.active}><option value="anthropic">Anthropic</option><option value="custom">Custom</option></select></label>
            <label>Anthropic model<input name="anthropicModel" maxLength={100} defaultValue={settings.provider.anthropicModel} /></label>
            <label>Custom HTTPS base URL<input name="customBaseUrl" maxLength={200} type="url" defaultValue={settings.provider.customBaseUrl} /></label>
            <label>Custom model<input name="customModel" maxLength={100} defaultValue={settings.provider.customModel} /></label>
            <label><input type="checkbox" name="fallbackToCustom" defaultChecked={settings.provider.fallbackToCustom} /> Allow custom fallback for temporary provider failures</label>
            <p>Your question and enabled counts are sent to the selected provider.</p>
          </fieldset>

          <fieldset>
            <legend>Limits</legend>
            <label>Requests per minute<input name="perMinute" type="number" min="1" max="10" step="1" defaultValue={settings.limits.perMinute} /></label>
            <label>Requests per month<input name="perMonth" type="number" min="1" max="1000" step="1" defaultValue={settings.limits.perMonth} /></label>
            <label>Maximum output tokens<input name="maxOutputTokens" type="number" min="50" max="800" step="1" defaultValue={settings.limits.maxOutputTokens} /></label>
            <label>Temperature<input name="temperature" type="number" min="0" max="1" step="0.1" defaultValue={settings.limits.temperature} /></label>
          </fieldset>
          <button className="btn dark" type="submit">Save settings</button>
        </form>

        <section className="settings-secrets">
          <h2>Provider keys</h2>
          {!encryptionReady && <p className="form-error" role="alert">Encrypted key storage is not configured; key inputs are disabled.</p>}
          <p>Rotation procedure: change ASSISTANT_SECRET_KEY, then re-enter both provider keys.</p>
          {['anthropic', 'custom'].map((name) => (
            <div className="settings-secret" key={name}>
              <h3>{name === 'anthropic' ? 'Anthropic' : 'Custom'}</h3>
              <p>{secrets[name].set ? `Set · ••••${secrets[name].last4 ?? ''}` : 'Not set'}</p>
              {unreadable[name] && <p className="form-error" role="alert">Stored key cannot be read; please re-enter it.</p>}
              <form action={saveAssistantSecret}>
                <input type="hidden" name="name" value={name} />
                <label>API key<input type="password" name="value" minLength={8} maxLength={400} autoComplete="new-password" disabled={!encryptionReady} /></label>
                <button className="btn dark" type="submit" disabled={!encryptionReady}>Save key</button>
              </form>
              {secrets[name].set && <form action={removeAssistantSecret}>
                <input type="hidden" name="name" value={name} />
                <button className="btn light" type="submit">Remove key</button>
              </form>}
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
