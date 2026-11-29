// Loopback Playwright provider ONLY. Not imported by the application or Next configuration.
const { createHmac } = require('node:crypto');
const owner = '11111111-1111-4111-8111-111111111111',
  org = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  factor = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url'),
  sign = (v) => createHmac('sha256', 'private-browser-fixture-only').update(v).digest('base64url');
const user = {
  id: owner,
  factors: [{ id: factor, factor_type: 'totp', status: 'verified', friendly_name: 'Fixture authenticator' }],
};
function session(aal) {
  const now = Math.floor(Date.now() / 1000),
    b =
      b64({ alg: 'HS256', typ: 'JWT' }) +
      '.' +
      b64({ sub: owner, aal, role: 'authenticated', iat: now, exp: now + 3600 });
  return {
    access_token: b + '.' + sign(b),
    refresh_token: 'fixture-only',
    expires_in: 3600,
    token_type: 'bearer',
    user,
  };
}
function assurance(header) {
  try {
    const [h, p, s] = header.split(' ')[1].split('.');
    if (sign(h + '.' + p) === s) return JSON.parse(Buffer.from(p, 'base64url')).aal;
  } catch {}
  return null;
}
module.exports = { org, owner, factor, user, session, assurance };
