import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('session refresh matcher covers private owner, crew, onboarding, and intake surfaces with no-store', async () => {
  const source = await readFile(new URL('../proxy.js', import.meta.url), 'utf8');
  assert.match(source, /matcher:\s*\[[^\]]*'\/owner\/:path\*'/s);
  assert.match(source, /matcher:\s*\[[^\]]*'\/crew\/:path\*'/s);
  assert.match(source, /matcher:\s*\[[^\]]*'\/onboarding\/:path\*'/s);
  assert.match(source, /matcher:\s*\[[^\]]*'\/api\/owner\/:path\*'/s);
  assert.match(source, /matcher:\s*\[[^\]]*'\/api\/onboarding\/:path\*'/s);
  assert.match(source, /Cache-Control',\s*'private, no-store'/);
});
