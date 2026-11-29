export const json = (body, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
  });
export const error = (code, status) => json({ error: code }, status);
export async function readBody(req, max = 16384) {
  if (
    req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json' ||
    Number(req.headers.get('content-length')) > max
  )
    throw Error('invalid');
  const r = req.body?.getReader();
  if (!r) throw Error('invalid');
  const parts = [];
  let len = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    len += value.length;
    if (len > max) {
      await r.cancel();
      throw Error('large');
    }
    parts.push(value);
  }
  const body = JSON.parse(Buffer.concat(parts).toString('utf8'));
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error('invalid');
  return body;
}
export const sameOrigin = (req) =>
  !!process.env.APP_ORIGIN && req.headers.get('origin') === process.env.APP_ORIGIN;
