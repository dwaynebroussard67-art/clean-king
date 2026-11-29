import test from 'node:test';
import assert from 'node:assert/strict';
import { rateKey, requestIP, allowedHit, tooMany } from '../lib/server/rate-limit.mjs';
test('limiter keys separate origins and actions, missing DB fails closed', async () => {
  let h = new Headers({ 'x-forwarded-for': '192.0.2.1, 192.0.2.2' });
  assert.equal(requestIP(h), '192.0.2.1');
  assert.equal(requestIP(new Headers()), 'unknown');
  let a = rateKey('fixture', 'a', 'scan', 'private');
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, rateKey('fixture', 'b', 'scan', 'private'));
  assert.notEqual(a, rateKey('fixture', 'a', 'login', 'private'));
  assert.equal(await allowedHit(null, 'scan', [], 10, 60), false);
  assert.equal(tooMany().headers.get('retry-after'), '60');
});
