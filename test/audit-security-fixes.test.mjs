import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('onboarding reveal route never reads stepUpAt from client request body', async () => {
  const revealSource = await readFile(new URL('../app/api/owner/onboarding/reveal/route.js', import.meta.url), 'utf8');
  assert.doesNotMatch(revealSource, /body\.stepUpAt|const\s*\{[^}]*stepUpAt[^}]*\}\s*=\s*parsed\.body/);
  assert.match(revealSource, /verifiedStepUpTimestamp\(auth\.session\)/);
  assert.match(revealSource, /sameOriginRequest\(request\)/);
});

test('employee onboarding route passes keyringFromEnv(), checks origin, and rate-limits submissions', async () => {
  const empSource = await readFile(new URL('../app/api/onboarding/employee/route.js', import.meta.url), 'utf8');
  assert.match(empSource, /const keyring = keyringFromEnv\(\)/);
  assert.match(empSource, /submitEmployeeLink\(\{\s*rpc,\s*keyring,\s*token,\s*values\s*\}\)/);
  assert.match(empSource, /sameOriginRequest\(request\)/);
  assert.match(empSource, /rateLimitCheck\(clientKey\(request\),\s*'employee_link_submit'/);
});

test('owner onboarding confirm route calls session RPC (authenticated) and onboarding page posts to /api/owner/onboarding/confirm', async () => {
  const confirmSource = await readFile(new URL('../app/api/owner/onboarding/confirm/route.js', import.meta.url), 'utf8');
  assert.match(confirmSource, /makeSessionRpc\(auth\.session\)/);
  assert.doesNotMatch(confirmSource, /makeAdminRpc/);

  const clientSource = await readFile(new URL('../app/owner/onboarding/onboarding-client.js', import.meta.url), 'utf8');
  assert.match(clientSource, /fetch\('\/api\/owner\/onboarding\/confirm'/);
});

test('owner assistant and actions routes enforce OWNER_ASSISTANT_ENABLED, active memberships, and exact head counts', async () => {
  const assistantRoute = await readFile(new URL('../app/api/owner/assistant/route.js', import.meta.url), 'utf8');
  assert.match(assistantRoute, /process\.env\.OWNER_ASSISTANT_ENABLED !== 'true'/);
  assert.match(assistantRoute, /\.eq\('active',\s*true\)/);

  const actionsRoute = await readFile(new URL('../app/api/owner/assistant/actions/route.js', import.meta.url), 'utf8');
  assert.match(actionsRoute, /process\.env\.OWNER_ASSISTANT_ENABLED !== 'true'/);
  assert.match(actionsRoute, /sameOriginRequest\(request\)/);
  assert.match(actionsRoute, /\.eq\('active',\s*true\)/);

  const bubblesHandler = await readFile(new URL('../lib/server/bubbles-handler.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(bubblesHandler, /from\('jobs'\)[^\n]*maybeSingle|from\('applicants'\)[^\n]*maybeSingle|from\('leads'\)[^\n]*maybeSingle/);
  assert.match(bubblesHandler, /count:\s*'exact',\s*head:\s*true/);
});
