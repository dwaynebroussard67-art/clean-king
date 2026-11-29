import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = (file) => readFile(new URL('../' + file, import.meta.url), 'utf8');
// Check the production routes actually mount the shared handlers exercised by operations-handlers,
// private-hiring-flow and bubbles-live. Do not rely on a guard in an unused handler.
test('mounted vault endpoints keep verified claims, same-origin mutations and shared admission', async () => {
  assert.match(await source('app/api/owner/onboarding/reveal/route.js'), /ownerRoute\('reveal'\)/);
  assert.match(await source('app/api/onboarding/employee/route.js'), /POST\s*=\s*employeeRoute/);
  const h = await source('lib/server/onboard-http.mjs'),
    deps = await source('lib/server/onboard-routes.js');
  assert.doesNotMatch(h, /b\.stepUpAt|body\.stepUpAt/);
  assert.match(h, /client\.auth\.getClaims\(\)/);
  assert.match(h, /Date\.parse\(user\.last_sign_in_at\)/);
  assert.match(h, /req\.headers\.get\('origin'\) !== origin\(\)/);
  assert.match(deps, /allowedHit\(adminClient\(\), 'employee-link'/);
  assert.match(deps, /keyring: keyringFromEnv/);
  assert.match(h, /submitEmployeeLink\(\{ rpc, keyring: ring, token, values: b.values \}\)/);
});
test('mounted confirmation uses the authenticated session and selected org, not a caller-provided actor', async () => {
  assert.match(await source('app/api/owner/onboarding/confirm/route.js'), /ownerRoute\('confirm'\)/);
  assert.match(await source('lib/server/onboard-http.mjs'), /client\.rpc\('confirm_my_org_onboarding'/);
  assert.match(
    await source('app/owner/onboarding/confirm-items.js'),
    /fetch\('\/api\/owner\/onboarding\/confirm'/,
  );
});
test('public chat, owner chat, settings and manual actions mount separate access paths', async () => {
  for (const [path, kind] of [
    ['bubbles', 'public-chat'],
    ['owner/assistant', 'owner-chat'],
    ['owner/bubbles/settings', 'settings'],
  ])
    assert.match(await source(`app/api/${path}/route.js`), new RegExp(`bubblesRoute\\(req,\\s*'${kind}'`));
  const act = await source('app/api/owner/assistant/actions/route.js');
  assert.match(act, /bubblesOwner\(req,\s*cfg\)/);
  assert.match(act, /ownerOn/);
  assert.match(act, /confirmed/);
  assert.doesNotMatch(
    await source('lib/server/bubbles-live.mjs'),
    /executeBubblesAction|list_applicants|bubbles_memories/,
  );
});
