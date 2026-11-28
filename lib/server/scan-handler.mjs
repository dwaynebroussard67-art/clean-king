import { createHash, createHmac, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { json, error, readBody } from './http.mjs';
import { tooMany } from './rate-limit.mjs';
import { seconds, unpack } from './session-window.mjs';
const token = z.string().regex(/^[\w-]{43}$/);
const input = z
  .object({
    token: token.optional(),
    location: z
      .object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        accuracy: z.number().int().min(0).max(100000),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();
export function createScanHandler({ access, admin, origin, key, cookie, remember }) {
  return async (req) => {
    if (!origin() || req.headers.get('origin') !== origin()) return error('origin', 403);
    try {
      const auth = await access();
      if (!auth) return error('sign_in', 401);
      let parsed;
      try {
        parsed = input.safeParse(await readBody(req));
      } catch {
        return error('invalid_scan', 400);
      }
      if (!parsed.success) return error('invalid_scan', 400);
      const body = parsed.data,
        secret = key();
      if (!secret) return error('unavailable', 503);
      const pending = unpack('scan', await cookie('lcj_scan'), secret);
      const hash = body.token
        ? createHash('sha256').update(body.token).digest('hex')
        : pending?.exp >= seconds()
          ? pending.hash
          : null;
      if (!hash) return error('scan_again', 400);
      const prior = await cookie('lcj_device');
      const device = /^[a-f0-9]{32}$/.test(prior || '') ? prior : randomBytes(16).toString('hex');
      const loc = body.location;
      const rpc = admin();
      if (!rpc) return tooMany();
      let admission;
      try {
        admission = await rpc.rpc('record_scan', {
          p_org: auth.org,
          p_user: auth.user.id,
          p_token_hash: hash,
          p_device_hash: createHmac('sha256', secret)
            .update([auth.org, auth.user.id, device].join(':'))
            .digest('hex'),
          p_lat: loc?.lat ?? null,
          p_lng: loc?.lng ?? null,
          p_accuracy: loc?.accuracy ?? null,
        });
      } catch {
        return tooMany();
      }
      const { data, error: dbError } = admission;
      const row = data?.[0];
      if (dbError || !row) return tooMany();
      if (row.result === 'rate_limited') return tooMany();
      await remember(device);
      return json({
        result: row.result,
        area: row.area_label,
        cartFirst: row.flags?.includes('cart_first_required') === true,
        cartConfirmed: row.flags?.includes('cart_confirmed') === true,
      });
    } catch {
      return error('unavailable', 503);
    }
  };
}
