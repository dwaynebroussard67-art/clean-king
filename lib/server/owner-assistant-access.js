import 'server-only';
import { createSettingsStore } from './assistant-settings-store.mjs';
import { ownerAccess } from './access';
export async function getAuthorizedAssistantContext(requested = null) {
  const ctx = await ownerAccess(requested);
  return ctx
    ? {
        ...ctx,
        store: createSettingsStore({ client: ctx.client, secretKey: process.env.ASSISTANT_SECRET_KEY }),
      }
    : null;
}
