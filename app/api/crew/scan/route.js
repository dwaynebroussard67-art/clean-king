import { cookies } from 'next/headers';
import { workerAccess } from '../../../../lib/server/access';
import { adminClient } from '../../../../lib/server/supabase';
import { createScanHandler } from '../../../../lib/server/scan-handler.mjs';
import { options } from '../../../../lib/server/session-window.mjs';
export const POST = createScanHandler({
  access: workerAccess,
  admin: adminClient,
  origin: () => process.env.APP_ORIGIN,
  key: () => process.env.SUPABASE_SERVICE_ROLE_KEY,
  cookie: async (n) => (await cookies()).get(n)?.value,
  remember: async (d) => {
    const jar = await cookies();
    jar.set('lcj_device', d, options(90 * 86400));
    jar.delete('lcj_scan');
  },
});
