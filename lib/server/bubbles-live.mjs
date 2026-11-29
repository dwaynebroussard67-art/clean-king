import { z } from 'zod';
import { callProvider } from '../ai/index.mjs';
import { MODELS, initialOptions } from '../bubbles.mjs';
import { open, seal } from './envelope-vault.mjs';
import { json, error, readBody } from './http.mjs';
import { rateKey, requestIP } from './rate-limit.mjs';

const options = z
  .strictObject({
    provider: z.enum(['openai', 'anthropic']),
    model: z.string(),
    ownerOn: z.boolean(),
    publicOn: z.boolean(),
    includeCounts: z.boolean(),
    tone: z.enum(['friendly', 'concise', 'professional']),
    publicNotes: z.string().trim().max(600),
    ownerNotes: z.string().trim().max(800),
    ownerLimit: z.int().min(0).max(1000),
    publicLimit: z.int().min(0).max(1000),
  })
  .refine((v) => MODELS[v.provider].includes(v.model));
const version = z.int().min(0).max(2147483646);
const update = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('status') }),
  z.strictObject({ action: z.literal('remove'), version }),
  z.strictObject({ action: z.literal('save'), version, options, apiKey: z.string().max(512).optional() }),
]);
const chat = z
  .strictObject({
    message: z.string().trim().min(1).max(2500),
    language: z.enum(['en', 'es']).default('en'),
    history: z
      .array(
        z.strictObject({ role: z.enum(['user', 'assistant']), text: z.string().trim().min(1).max(1000) }),
      )
      .max(6)
      .default([]),
  })
  .refine(
    (v) => v.history.length % 2 === 0 && v.history.every((m, i) => m.role === (i % 2 ? 'assistant' : 'user')),
  );
const keyContext = (org, provider) => ({ orgId: org, subjectKey: 'bubbles-connection', fieldKey: provider });
const secretLike =
  /\b(?:sk-[\w-]{12,}|sb_secret_[\w-]+|[a-f0-9]{64}\b|eyJ[\w-]+\.eyJ[\w-]+\.|\d{3}-\d{2}-\d{4})/;
const publicContext =
  'You are Bubbles, the public site guide for Louisiana Commercial Janitor. Discuss the published commercial cleaning services, quote planning (/quote), Careers (/apply) and optional employee invitations (/crew/referrals). Never claim intake is open, promise a quote, give private records or take actions. You have no access to business records, passwords, files, customer accounts or tools. Do not ask for personal details. The public guide covers offices and workspaces, floors and entryways, and glass and shared surfaces. For a quote, suggest noting building size, use, floor materials, access restrictions and preferred frequency. No referral code is required to apply; an approved employee creates optional invitations at /crew/referrals when enabled. Never invent prices, clients, certifications or opening hours. Direct people to the appropriate form for current availability.';
const ownerContext =
  'You are Bubbles in a private read-only owner dashboard for Louisiana Commercial Janitor. Help draft, plan, explain and discuss the business. Never claim you changed a record or contacted someone. Only supplied aggregate counts are available. Do not invent missing counts or identify people.';

// Official provider endpoints only; no caller-controlled base URLs. A metadata test does not generate paid text.
export async function verifyModel(provider, model, key, fetcher = fetch) {
  const anthropic = provider === 'anthropic';
  if (
    !MODELS[provider]?.includes(model) ||
    !(anthropic ? /^sk-ant-[\w-]{12,}$/ : /^sk-(?!ant-)[\w-]{12,}$/).test(key)
  )
    return false;
  const r = await fetcher(
    `https://api.${anthropic ? 'anthropic' : 'openai'}.com/v1/models/${encodeURIComponent(model)}`,
    {
      headers: anthropic
        ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
        : { Authorization: `Bearer ${key}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!r.ok) return false;
  const body = await r.json();
  return body?.id === model;
}
export function createBubblesService(deps) {
  return async function handle(req, kind) {
    const cfg = deps.binding(req.headers.get('host'));
    if (kind === 'public-status') {
      try {
        return json({
          live:
            !!cfg &&
            !!deps.ring() &&
            (await deps.rpc('bubbles_public_enabled', { p_origin: cfg.origin })) === true,
        });
      } catch {
        return json({ live: false });
      }
    }
    if (!cfg || (kind !== 'settings' && !deps.ring())) return error('not_configured', 503);
    if (
      req.headers.get('origin') !== cfg.origin ||
      req.headers.get('content-type')?.split(';')[0] !== 'application/json'
    )
      return error('rejected', 403);
    try {
      const privateMode = kind !== 'public-chat';
      const owner = privateMode ? await deps.owner(req, cfg) : null;
      if (privateMode && !owner?.id)
        return error(owner?.error || 'sign_in', owner?.error === 'setup' ? 503 : owner?.error ? 403 : 401);
      const actor = owner?.id ?? null;
      let input;
      try {
        input = await readBody(req, 8192);
      } catch {
        return error('invalid', 400);
      }
      if (kind === 'settings') {
        const parsed = update.safeParse(input);
        if (!parsed.success) return error('invalid', 400);
        const v = parsed.data,
          base = { p_origin: cfg.origin, p_actor: actor };
        if (v.action === 'status') {
          const status = await deps.rpc('bubbles_admin_settings', base);
          if (!status || !Number.isInteger(status.version)) return error('setup', 503);
          const ring = deps.ring(),
            result = { version: status.version, vaultReady: !!ring };
          if (status.version) {
            // Project metadata explicitly; neither sealed material nor arbitrary RPC fields belong in the browser.
            for (const field of [...Object.keys(initialOptions), 'lastFour', 'checkedAt'])
              result[field] = status[field];
            try {
              result.keyVersionReady = !!ring?.get(status.keyVersion);
            } catch {
              result.keyVersionReady = false;
            }
          }
          return json(result);
        }
        const ring = deps.ring();
        let box = null;
        if (v.action === 'save' && !ring) return error('vault_unavailable', 503);
        if (
          v.action === 'save' &&
          (secretLike.test(v.options.publicNotes) || secretLike.test(v.options.ownerNotes))
        )
          return error('private_input', 400);
        if (v.apiKey) {
          let verified = false;
          try {
            verified = await (deps.verify || verifyModel)(v.options.provider, v.options.model, v.apiKey);
          } catch {
            return error('check_failed', 502);
          }
          if (!verified) return error('key_rejected', 422);
          box = seal(
            v.apiKey,
            keyContext(owner.org, v.options.provider),
            ring.get(ring.current),
            ring.current,
          );
        }
        const result = await deps.rpc('bubbles_update_settings', {
          ...base,
          p_version: v.version,
          p_options: v.options ?? {},
          p_sealed: box,
          p_last_four: box ? v.apiKey.slice(-4) : null,
          p_key_version: box ? ring.current : null,
          p_remove: v.action === 'remove',
        });
        if (result === 'conflict') return error('conflict', 409);
        if (result === 'key_required') return error('key_required', 422);
        return result === (v.action === 'remove' ? 'removed' : 'saved')
          ? json({ ok: true })
          : error('not_saved', 503);
      }
      const parsed = chat.safeParse(input);
      if (!parsed.success) return error('invalid', 400);
      const { message, language, history } = parsed.data;
      if ([message, ...history.map((m) => m.text)].some((s) => secretLike.test(s)))
        return error('private_input', 400);
      const reservation = await deps.rpc('bubbles_reserve', {
        p_origin: cfg.origin,
        p_actor: actor,
        p_audience: privateMode ? 'owner' : 'public',
        p_ip_hash: rateKey(cfg.serviceKey, cfg.origin, 'bubbles', requestIP(req.headers)),
      });
      if (['budget', 'rate'].includes(reservation?.state)) return error('rate_limited', 429);
      if (reservation?.state !== 'ok' || (privateMode && reservation.org !== owner.org))
        return error('disabled', 503);
      const { provider, model, org, notes, tone, sealed, keyVersion } = reservation;
      if (!MODELS[provider]?.includes(model)) return error('provider_not_set', 503);
      let key;
      try {
        key = open(sealed, keyContext(org, provider), deps.ring().get(keyVersion));
      } catch {
        return error(privateMode ? 'key_unreadable' : 'provider_failed', 503);
      }
      let system = privateMode ? ownerContext : publicContext;
      system += `\nLanguage: ${language === 'es' ? 'Spanish' : 'English'}. Tone: ${tone}.\n${privateMode ? 'Owner preferences' : 'Approved public information'}: ${notes || '(none)'}`;
      if (privateMode && reservation.includeCounts) {
        try {
          system += '\nAuthorized totals: ' + JSON.stringify(await deps.counts(owner));
        } catch {
          system += '\nCounts unavailable.';
        }
      }
      try {
        const result = await (deps.complete || callProvider)({
          provider: provider === 'openai' ? 'custom' : 'anthropic',
          baseUrl: provider === 'openai' ? 'https://api.openai.com/v1' : undefined,
          apiKey: key,
          model,
          system,
          messages: [
            ...history.map((m) => ({ role: m.role, content: m.text })),
            { role: 'user', content: message },
          ],
          maxTokens: 400,
          temperature: 0.4,
          timeoutMs: 16000,
        });
        return json({ answer: result.text, meta: { tier: 'ai', provider: result.provider, model } });
      } catch (e) {
        return error(privateMode && e?.code === 'auth' ? 'key_rejected' : 'provider_failed', 502);
      }
    } catch {
      return error('setup', 503);
    }
  };
}
