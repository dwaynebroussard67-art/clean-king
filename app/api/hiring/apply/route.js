import { hiringIntakeConfig } from '../../../../lib/hiring-config.mjs';
import { createHiringHandler } from '../../../../lib/server/hiring-handler.mjs';
import { adminClient } from '../../../../lib/server/supabase';

export const runtime = 'nodejs';
export const POST = createHiringHandler({ getConfig: host => hiringIntakeConfig(process.env, host), createAdmin: adminClient });
