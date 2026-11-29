'use server';

import { redirect } from 'next/navigation';
import { parseSettings } from '../../../../lib/assistant-settings-schema.mjs';
import { getAuthorizedAssistantContext } from '../../../../lib/server/owner-assistant-access.js';
import { validateCustomBaseUrl } from '../../../../lib/ai/index.mjs';
import { PROVIDER_IDS } from '../../../../lib/ai/provider-adapter.js';
import { keyringFromEnv } from '../../../../lib/server/envelope-vault.mjs';
import { createProviderKeyVault } from '../../../../lib/server/provider-key-vault.mjs';
import { adminClient } from '../../../../lib/server/supabase.js';

const SETTINGS_PATH = '/owner/assistant/settings';

function makeVault() {
  const keyring = keyringFromEnv();
  const admin = adminClient();
  if (!keyring || !admin) return null;
  const rpc = async (name, args) => admin.rpc(name, args);
  return createProviderKeyVault({ keyring, rpc });
}

export async function saveAssistantSettings(form) {
  const context = await getAuthorizedAssistantContext();
  if (!context) redirect('/owner/login');
  const current = await context.store.load();
  const value = formSettings(form);
  const parsed = parseSettings(value);
  if (!parsed.ok) redirect(`${SETTINGS_PATH}?state=invalid`);
  if (parsed.value.provider.customBaseUrl) {
    const checked = validateCustomBaseUrl(parsed.value.provider.customBaseUrl, {
      allowLocal: process.env.AI_ALLOW_LOCAL_CUSTOM === 'true' && process.env.NODE_ENV !== 'production',
    });
    if (!checked.ok) redirect(`${SETTINGS_PATH}?state=invalid`);
  }
  const expectedVersion = Number(form.get('expectedVersion'));
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion !== current.version) {
    redirect(`${SETTINGS_PATH}?state=conflict`);
  }
  const result = await context.store.save(parsed.value, expectedVersion);
  if (result.result === 'conflict') redirect(`${SETTINGS_PATH}?state=conflict`);
  if (result.result !== 'ok') redirect(`${SETTINGS_PATH}?state=invalid`);
  redirect(`${SETTINGS_PATH}?state=saved`);
}

export async function saveAssistantSecret(form) {
  const context = await getAuthorizedAssistantContext();
  if (!context) redirect('/owner/login');
  const name = String(form.get('name') ?? '');
  const value = String(form.get('value') ?? '');
  if (!['anthropic', 'custom'].includes(name) || value.length < 8 || value.length > 400) {
    redirect(`${SETTINGS_PATH}?state=secret-invalid`);
  }

  let savedLegacy = false;
  let savedVault = false;
  let encryptionMissing = true;

  try {
    savedLegacy = await context.store.setSecret(name, value);
    encryptionMissing = false;
  } catch (error) {
    if (error?.message !== 'encryption_not_ready') {
      redirect(`${SETTINGS_PATH}?state=secret-invalid`);
    }
  }

  const vault = makeVault();
  if (vault && context.organizationId) {
    encryptionMissing = false;
    const { settings } = await context.store.load().catch(() => ({ settings: null }));
    const providerId = name === 'anthropic' ? PROVIDER_IDS.ANTHROPIC : PROVIDER_IDS.OPENAI_COMPATIBLE;
    const model = name === 'anthropic'
      ? (settings?.provider?.anthropicModel || 'claude-sonnet-5-5')
      : (settings?.provider?.customModel || 'gpt-4o');
    const baseURL = name === 'custom' ? (settings?.provider?.customBaseUrl || null) : null;

    const vaultRes = await vault.saveProviderKey(context.organizationId, context.user.id, {
      id: providerId,
      apiKey: value,
      model,
      baseURL,
    });
    savedVault = !!vaultRes?.ok;
  }

  if (encryptionMissing) redirect(`${SETTINGS_PATH}?state=encryption-not-ready`);
  redirect(`${SETTINGS_PATH}?state=${savedLegacy || savedVault ? 'secret-saved' : 'secret-invalid'}`);
}

export async function removeAssistantSecret(form) {
  const context = await getAuthorizedAssistantContext();
  if (!context) redirect('/owner/login');
  const name = String(form.get('name') ?? '');
  const removedLegacy = await context.store.clearSecret(name).catch(() => false);
  const vault = makeVault();
  let removedVault = false;
  if (vault && context.organizationId && ['anthropic', 'custom'].includes(name)) {
    const providerId = name === 'anthropic' ? PROVIDER_IDS.ANTHROPIC : PROVIDER_IDS.OPENAI_COMPATIBLE;
    const res = await vault.deleteProviderKey(context.organizationId, context.user.id, providerId);
    removedVault = !!res?.ok;
  }
  redirect(`${SETTINGS_PATH}?state=${removedLegacy || removedVault ? 'secret-removed' : 'secret-unset'}`);
}

function formSettings(form) {
  return {
    version: 1,
    enabled: form.get('enabled') === 'on',
    persona: {
      name: String(form.get('personaName') ?? ''),
      ownerName: String(form.get('ownerName') ?? ''),
      tone: String(form.get('tone') ?? ''),
      emoji: String(form.get('emoji') ?? ''),
      length: String(form.get('length') ?? ''),
    },
    voice: {
      speakReplies: form.get('speakReplies') === 'on',
      rate: Number(form.get('rate')),
      pitch: Number(form.get('pitch')),
      voiceName: String(form.get('voiceName') ?? '') || null,
    },
    capabilities: {
      counts: form.get('counts') === 'on',
      emailHealth: form.get('emailHealth') === 'on',
    },
    provider: {
      active: String(form.get('active') ?? ''),
      anthropicModel: String(form.get('anthropicModel') ?? ''),
      customBaseUrl: String(form.get('customBaseUrl') ?? ''),
      customModel: String(form.get('customModel') ?? ''),
      fallbackToCustom: form.get('fallbackToCustom') === 'on',
    },
    limits: {
      perMinute: Number(form.get('perMinute')),
      perMonth: Number(form.get('perMonth')),
      maxOutputTokens: Number(form.get('maxOutputTokens')),
      temperature: Number(form.get('temperature')),
    },
  };
}
