import { parseIntake } from '../intake.mjs';

const MAX_BODY_BYTES = 16384;
export const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
export const fail = (status, error) => reply({ error }, status);

// Enforce the byte limit on the actual stream, not just a potentially missing/forged header.
async function readJson(request) {
  const reader = request.body?.getReader();
  if (!reader) return { error: 'invalid' };
  const chunks = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) { await reader.cancel(); return { error: 'large' }; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return { data: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) }; }
  catch { return { error: 'invalid' }; }
}

// Returns a validated input or a public, non-sensitive error response.
export async function readIntake(request, config) {
  const type = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (request.headers.get('origin') !== config.origin || type !== 'application/json') return fail(403, 'Request rejected.');
  const declaredLength = request.headers.get('content-length');
  if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > MAX_BODY_BYTES) return fail(413, 'Request too large.');
  let parsedBody;
  try { parsedBody = await readJson(request); } catch { return fail(400, 'Invalid request.'); }
  if (parsedBody.error === 'large') return fail(413, 'Request too large.');
  if (parsedBody.error) return fail(400, 'Invalid request.');
  const input = parseIntake(parsedBody.data);
  if (!input) return fail(400, 'Please check the form fields.');
  return input;
}

export async function verifyIntake(input, config, fetcher) {
  try {
    const verification = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
      body: JSON.stringify({ secret: config.secret, response: input.token }), signal: AbortSignal.timeout(8000),
    });
    if (!verification.ok) return fail(503, 'Verification unavailable. Please try again.');
    const result = await verification.json();
    if (result?.success !== true || result.hostname !== config.hostname || result.action !== input.kind) return fail(400, 'Verification expired. Please try again.');
    return null;
  } catch { return fail(503, 'Verification unavailable. Please try again.'); }
}
