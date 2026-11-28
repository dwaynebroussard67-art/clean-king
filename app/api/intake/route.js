import {privateHiringSelected} from '../../../lib/hiring-config.mjs';
import { after } from 'next/server';
import { processApplicationNotifications } from '../../../lib/server/application-notifications';
import { adminClient, intakeConfig, referralsEnabled, organizationByOrigin } from '../../../lib/server/supabase';
import { createIntakeHandler } from '../../../lib/server/intake-handler.mjs';

import { allowedHit, requestIP } from '../../../lib/server/rate-limit.mjs';
export const runtime = 'nodejs';
export const POST = createIntakeHandler({
  allowApplication: () => !privateHiringSelected(process.env),
  allowRequest: (req,kind) => allowedHit(adminClient(),'intake',[requestIP(req.headers),kind],15,60),
  getConfig: intakeConfig,
  referralsEnabled,
  createAdmin: adminClient,
  after,
  processNotifications: processApplicationNotifications,
  organizationByOrigin,
});
