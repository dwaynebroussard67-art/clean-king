import 'server-only';
import { ownerEndpoint, employeeEndpoint } from './onboard-http.mjs';
import { ownerAccess, adminRpc } from './access';
import { keyringFromEnv } from './envelope-vault.mjs';
import { allowedHit, requestIP } from './rate-limit.mjs';
import { adminClient } from './supabase';
const deps = { adminRpc, keyring: keyringFromEnv, origin: () => process.env.APP_ORIGIN };
export const ownerRoute = (op) => ownerEndpoint(op, { ...deps, access: ownerAccess });
export const employeeRoute = employeeEndpoint({
  ...deps,
  allowed: (req) => allowedHit(adminClient(), 'employee-link', [requestIP(req.headers)], 12, 60),
});
