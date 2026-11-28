export function boardDate(value, tz) {
  if (!value)
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error('date');
  const d = new Date(value + 'T12:00:00Z');
  if (d.toISOString().slice(0, 10) !== value) throw Error('date');
  return value;
}
export async function* dayPages(client, org, day, site) {
  let last = null;
  for (;;) {
    const { data, error } = await client.rpc('scan_day_events', {
      p_org: org,
      p_day: day,
      p_site: site || null,
      p_time: last?.scanned_at || null,
      p_id: last?.id || null,
    });
    if (error || !Array.isArray(data)) throw Error('board');
    yield data;
    if (data.length < 250) break;
    last = data.at(-1);
  }
}
export function csvCell(value) {
  let v = String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ');
  if (/^\s*[=+@-]/.test(v)) v = "'" + v;
  return '"' + v.replaceAll('"', '""') + '"';
}
