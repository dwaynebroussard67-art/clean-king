import { sessionClient, adminClient, ownerLoginEnabled } from '../../../../lib/server/supabase';
import { allowedHit } from '../../../../lib/server/rate-limit.mjs';
import { loginHandler } from '../../../../lib/server/login-handler.mjs';
export const POST = loginHandler({
  enabled: ownerLoginEnabled,
  origin: () => process.env.APP_ORIGIN,
  hit: (...args) => allowedHit(adminClient(), ...args),
  client: () => sessionClient({ bootstrap: true }),
});
