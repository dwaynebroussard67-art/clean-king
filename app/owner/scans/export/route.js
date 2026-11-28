import { adminClient } from '../../../../lib/server/supabase';
import { ownerAccess } from '../../../../lib/server/access';
import { boardDate, dayPages, csvCell } from '../../../../lib/server/scan-board.mjs';
import { error } from '../../../../lib/server/http.mjs';
export async function GET(req) {
  const q = new URL(req.url).searchParams;
  const a = await ownerAccess(q.get('org'));
  if (!a) return error('sign_in', 401);
  try {
    const { client: c, org } = a;
    const info = await c.from('organizations').select('timezone').eq('id', org).single();
    const day = boardDate(q.get('date'), info.data.timezone);
    const staff = await adminClient().rpc('scan_roster', { p_org: org, p_actor: a.user.id });
    if (staff.error) throw Error();
    const names = new Map(staff.data.map((x) => [x.user_id, x.display_name]));
    const pages = dayPages(c, org, day, q.get('site'));
    const first = await pages.next();
    const encoder = new TextEncoder();
    let page = first;
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'UTC,Site/Sitio,Area,Worker/Trabajador,Result/Resultado,Flags/Señales,Seconds/Segundos,Median/Mediana\r\n',
          ),
        );
      },
      async pull(controller) {
        try {
          if (page.done) {
            controller.close();
            return;
          }
          controller.enqueue(
            encoder.encode(
              page.value
                .map(
                  (r) =>
                    [
                      r.scanned_at,
                      r.site_name,
                      r.area_label,
                      names.get(r.user_id) || r.user_id,
                      r.result,
                      r.flags.join('|'),
                      r.seconds,
                      r.median_seconds,
                    ]
                      .map(csvCell)
                      .join(',') + '\r\n',
                )
                .join(''),
            ),
          );
          page = await pages.next();
        } catch {
          controller.error(Error('report_unavailable'));
        }
      },
      cancel() {
        return pages.return();
      },
    });
    return new Response(stream, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="scans-${day}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch {
    return error('report_unavailable', 400);
  }
}
