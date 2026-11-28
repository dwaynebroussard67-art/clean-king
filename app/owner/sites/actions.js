'use server';
import { randomBytes, createHash } from 'node:crypto';
import QRCode from 'qrcode';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { ownerAccess } from '../../../lib/server/access';
import { adminClient } from '../../../lib/server/supabase';
import { allowedHit } from '../../../lib/server/rate-limit.mjs';
const id = z.uuid();
const digest = (t) => createHash('sha256').update(t).digest('hex');
async function code() {
  const t = randomBytes(32).toString('base64url');
  return {
    hash: digest(t),
    image: await QRCode.toDataURL(`${process.env.APP_ORIGIN}/s/${t}`, {
      width: 256,
      margin: 4,
      errorCorrectionLevel: 'M',
    }),
  };
}
export async function changeSite(_prior, form) {
  try {
    const org = id.parse(form.get('org'));
    const ctx = await ownerAccess(org);
    if (!ctx) throw Error();
    const db = ctx.client;
    const action = form.get('action'),
      data = Object.fromEntries(
        [...form].filter(([k]) => !k.startsWith('$')).map(([k, v]) => [k, v === '' ? null : v]),
      );
    let sheet = [];
    if (action === 'invite') {
      const email = z.email().max(254).parse(data.email),
        label = z.string().trim().min(1).max(80).parse(data.label);
      const admin = adminClient();
      if (!admin || !(await allowedHit(admin, 'crew-invite', [org, ctx.user.id], 10, 3600))) throw Error();
      const { data: r, error } = await admin.auth.admin.inviteUserByEmail(email, {
        redirectTo: process.env.APP_ORIGIN + '/crew/activate',
      });
      if (error || !r?.user?.id) throw Error();
      const member = await admin.rpc('enroll_scan_employee', {
        p_org: org,
        p_actor: ctx.user.id,
        p_user: r.user.id,
        p_label: label,
      });
      if (member.error) throw Error();
    } else if (action === 'print') {
      const ids = [...new Set(form.getAll('area'))];
      if (!ids.length || ids.length > 100 || data.confirm !== 'yes') throw Error();
      const { data: areas, error } = await db
        .from('site_areas')
        .select('id,label,sites!inner(name)')
        .eq('organization_id', org)
        .eq('site_id', id.parse(data.site_id))
        .eq('active', true)
        .in(
          'id',
          ids.map((v) => id.parse(v)),
        );
      if (error || areas.length !== ids.length) throw Error();
      const codes = [];
      for (const a of areas) {
        const c = await code();
        codes.push({ id: a.id, token_hash: c.hash });
        sheet.push({ image: c.image, site: a.sites.name, label: a.label });
      }
      if (
        (
          await adminClient().rpc('rotate_site_codes', {
            p_actor: ctx.user.id,
            p_org: org,
            p_site: data.site_id,
            p_codes: codes,
          })
        ).error
      )
        throw Error();
    } else {
      if (!['site', 'edit_site', 'area', 'schedule_area', 'assign', 'cancel'].includes(action)) throw Error();
      data.require_cart_first = data.require_cart_first === 'on';
      if (action === 'edit_site' || action === 'schedule_area') data.active = data.active === 'on';
      data.days_of_week = form.getAll('days_of_week');
      if (action === 'area') {
        const s = await db
          .from('sites')
          .select('name')
          .eq('organization_id', org)
          .eq('id', id.parse(data.site_id))
          .single();
        if (s.error) throw Error();
        const c = await code();
        data.token_hash = c.hash;
        sheet = [{ image: c.image, site: s.data.name, label: data.label }];
      }
      if (
        (
          await adminClient().rpc('manage_scan_site', {
            p_actor: ctx.user.id,
            p_org: org,
            p_action: action,
            p_data: data,
          })
        ).error
      )
        throw Error();
    }
    revalidatePath('/owner/sites');
    return { ok: true, sheet };
  } catch {
    return { ok: false };
  }
}
