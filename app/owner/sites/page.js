import Bi from '../bi';
import { adminClient } from '../../../lib/server/supabase';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ownerAccess } from '../../../lib/server/access';
import SiteForms from './site-forms';
export const dynamic = 'force-dynamic';
export default async function Sites({ searchParams }) {
  const a = await ownerAccess((await searchParams)?.org);
  if (!a) redirect('/owner/login');
  const { client: c, org } = a;
  const [sites, areas, staff, shifts, info] = await Promise.all([
    c
      .from('sites')
      .select('id,name,address,site_type,require_cart_first,radius_m,lat,lng,active')
      .eq('organization_id', org)
      .order('name'),
    c
      .from('site_areas')
      .select(
        'id,site_id,label,active,window_start,window_end,days_of_week,sort_priority,expected_minutes,min_seconds_since_prev',
      )
      .eq('organization_id', org)
      .order('sort_priority'),
    adminClient().rpc('scan_roster', { p_org: org, p_actor: a.user.id }),
    c
      .from('site_assignments')
      .select('id,site_id,user_id,starts_at,status')
      .eq('organization_id', org)
      .gt('ends_at', new Date().toISOString())
      .order('starts_at'),
    c.from('organizations').select('timezone').eq('id', org).single(),
  ]);
  return (
    <main className="owner-main ops">
      <Link className="no-print" href={'/owner?org=' + org}>
        ← Inbox / Bandeja
      </Link>
      <h1 className="no-print">
        <Bi en="Sites and assignments" es="Sitios y turnos" />
      </h1>
      {[sites, areas, staff, shifts, info].some((r) => r.error) ? (
        <p role="alert">Unavailable / No disponible</p>
      ) : (
        <SiteForms
          org={org}
          sites={sites.data}
          areas={areas.data}
          staff={staff.data}
          shifts={shifts.data}
          tz={info.data.timezone}
        />
      )}
    </main>
  );
}
