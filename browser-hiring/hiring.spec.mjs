import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const origin = 'https://127.0.0.1:3102';
test.beforeEach(async ({ context }) => {
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      const response = await route.fetch({
        url: route
          .request()
          .url()
          .replace(/^https:/, 'http:'),
        maxRedirects: 0,
      });
      return route.fulfill({ response });
    }
    if (url.origin === 'https://challenges.cloudflare.com')
      return route.fulfill({
        contentType: 'application/javascript',
        body: `window.turnstile={render:(el,o)=>{o.callback('browser-fixture');return 'w'},reset:()=>{},remove:()=>{}};`,
      });
    return route.abort();
  });
});

test('production Careers → Spanish review → receipt, without opening quotes or collecting SMS permissions', async ({
  page,
}) => {
  const posts = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().startsWith(origin + '/api/')) posts.push(r.url());
  });
  await page.goto('/?lang=es');
  await page.getByRole('link', { name: 'Solicitud de empleo', exact: true }).click();
  await expect(page.getByText('Antes de enviar tu solicitud')).toBeVisible();
  await expect(
    page.getByText(/No necesitas un código de recomendación de un empleado/).first(),
  ).toBeVisible();
  expect(await page.content()).not.toMatch(/fixture-hiring-service|fixture-ops-service|separate-ops-fixture/);
  await page.getByText('Privacidad y contacto', { exact: true }).click();
  await expect(page.getByRole('link', { name: 'careers@example.test' })).toHaveAttribute(
    'href',
    'mailto:careers@example.test',
  );
  await expect(page.getByText(/solo datos ficticios/)).toHaveCount(0);
  await expect(page.locator('[name=smsConsent],[name=referrer]')).toHaveCount(0);
  await expect(page.locator('[name=referralCode]')).toHaveValue('');
  await page.locator('[name=firstName]').fill('Ejemplo');
  await page.locator('[name=phone]').fill('2255550100');
  await page.locator('[name=area]').fill('Ejemplo');
  await page.locator('[name=shifts][value=nights]').check();
  await page.locator('[name=transportation]').selectOption('yes');
  await page.locator('[name=languages][value=es]').check();
  await page.getByRole('button', { name: 'Revisar solicitud' }).click();
  expect(posts).toEqual([]);
  await expect(page.getByRole('heading', { name: 'Revisa tu solicitud' })).toBeFocused();
  expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(page.getByRole('status')).toContainText('Recibimos tu solicitud');
  expect(posts).toEqual([origin + '/api/hiring/apply']);
  await page.goto('/quote');
  await expect(page.locator('[name=email]')).toHaveCount(0);
  await expect(page.getByText(/It does not send a request/).first()).toBeVisible();
});

test('production owner access opens only the hiring desk; an unapproved password cannot read applications', async ({
  page,
  request,
}) => {
  const providerCalls = [];
  await page.route('https://lcj-browser-fixture.supabase.co/**', (route) => {
    expect(route.request().headers().apikey).toBe('sb_publishable_hiring');
    providerCalls.push(new URL(route.request().url()).pathname);
    return route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid login credentials' }),
    });
  });
  // Verify redirects over the loopback transport before opening the secure browser origin.
  for (const [from, to] of [
    ['/owner', '/owner/login'],
    ['/owner/login', '/owner/hiring'],
  ]) {
    const res = await request.get('http://127.0.0.1:3102' + from, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers().location).toBe(to);
  }
  await page.goto('/owner/hiring');
  await expect(page.getByRole('heading', { name: 'Hiring inbox.' })).toBeVisible();
  await expect(page.getByText(/Send sign-in link/)).toHaveCount(0);
  expect(providerCalls).toEqual([]);
  await page.getByLabel('Business email').fill('tester@example.test');
  await page.getByLabel('Password', { exact: true }).fill('synthetic-only');
  await page.getByRole('button', { name: 'Continue to device verification' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Could not complete the request');
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
  expect(providerCalls).toEqual(['/auth/v1/token']);
  await expect(page.locator('.hiring-entry')).toHaveCount(0);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('hiring')))).toEqual(
    [],
  );
});

test('approved employee receives an Andy invitation; Careers accepts its fragment as optional, never includes the code in its URL or summary', async ({
  page,
}) => {
  const { default: fixture } = await import('../scripts/fixtures/bubbles-browser-identity.cjs');
  // The loopback provider recognizes this single synthetic invitation digest. Production uses Web Crypto.
  await page.addInitScript(() => {
    const original = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = (a) => (a instanceof Uint8Array && a.length === 32 ? a.fill(0xcc) : original(a));
  });
  let codeHash;
  const id = crypto.randomUUID(),
    expires = new Date(Date.now() + 7 * 86400_000).toISOString();
  await page.route('https://lcj-browser-fixture.supabase.co/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    expect(route.request().headers().apikey).toBe('sb_publishable_hiring');
    if (p === '/auth/v1/token') return route.fulfill({ json: fixture.session('aal1') });
    if (p.endsWith('/hiring_my_invitations')) return route.fulfill({ json: [] });
    if (p.endsWith('/hiring_employee_invite')) {
      codeHash = route.request().postDataJSON().p_hash;
      return route.fulfill({ json: { id, expires } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/crew/referrals');
  await page.getByLabel('Work email').fill('worker@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Employee sign in' }).click();
  await page.getByRole('button', { name: 'Create invitation' }).click();
  const code = await page.getByLabel('Manual code').inputValue();
  expect(code).toMatch(/^[a-f0-9]{64}$/);
  expect(codeHash).not.toBe(code);
  const link = await page.getByLabel('Private invitation link').inputValue();
  expect(link).toBe(origin + '/apply#ref=' + code);
  await page.goto(link);
  await expect(page).toHaveURL(origin + '/apply');
  await expect(page.locator('[name=referralCode]')).toHaveValue(code);
  await page.locator('[name=firstName]').fill('Example');
  await page.locator('[name=phone]').fill('2255550100');
  await page.locator('[name=area]').fill('Example town');
  await page.locator('[name=shifts][value=nights]').check();
  await page.locator('[name=transportation]').selectOption('yes');
  await page.locator('[name=languages][value=en]').check();
  await page.getByRole('button', { name: 'Review application' }).click();
  await expect(page.locator('.application-review')).toContainText('Invitation code included');
  await expect(page.locator('.application-review')).not.toContainText(code);
  await page.getByRole('button', { name: 'Submit application' }).click();
  await expect(page.getByRole('status')).toContainText('Your application was received');
});

test('verified owner saves a checked connection; both private and visitor chat use real application adapters with an isolated model fixture', async ({
  page,
  request,
}) => {
  const { default: f } = await import('../scripts/fixtures/bubbles-browser-identity.cjs');
  await page.route('https://separate-ops-fixture.supabase.co/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    expect(route.request().headers().apikey).toBe('sb_publishable_ops');
    const aal = f.assurance(route.request().headers().authorization);
    const body =
      path === '/auth/v1/token'
        ? f.session('aal1')
        : path.endsWith('/bubbles_owner_access')
          ? aal === 'aal2'
            ? { step: 'ready', org: f.org }
            : { step: 'factor' }
          : path.endsWith('/user')
            ? f.user
            : path.endsWith('/challenge')
              ? { id: crypto.randomUUID(), type: 'totp' }
              : path.endsWith('/verify')
                ? f.session('aal2')
                : {};
    return route.fulfill({ json: body });
  });
  const redirected = await request.get('http://127.0.0.1:3102/owner/assistant/settings', { maxRedirects: 0 });
  expect(redirected.headers().location).toBe('/owner/assistant?tab=settings');
  await page.goto('/owner/assistant?tab=settings');
  await expect(page.getByLabel('Provider API key')).toHaveCount(0);
  await page.getByLabel('Owner email').fill('owner@example.test');
  await page.getByLabel('Password', { exact: true }).fill('fixture-only');
  await page.getByRole('button', { name: 'Continue to verification' }).click();
  await page.getByLabel('Six-digit code').fill('123456');
  await page.getByRole('button', { name: 'Verify device' }).click();
  await expect(page.getByText(/No provider key is saved/)).toBeVisible();
  await page.getByRole('combobox', { name: 'Provider', exact: true }).selectOption('anthropic');
  await page.getByLabel('Provider API key').fill('sk-ant-' + crypto.randomUUID());
  await page.getByLabel('Enable AI for site visitors').check();
  await page.getByRole('button', { name: 'Save connection & settings' }).click();
  await expect(page.getByText(/Saved connection: Anthropic/)).toBeVisible();
  await expect(page.getByLabel('Provider API key')).toHaveValue('');
  await page.getByRole('button', { name: 'Private chat', exact: true }).click();
  await page.getByLabel('Your question', { exact: true }).fill('Plan an agenda');
  await page.getByRole('button', { name: 'Send question' }).click();
  await expect(page.getByRole('log')).toContainText('Fixture model reply (1 messages)');
  await page.getByLabel('Your question', { exact: true }).fill('Keep it short');
  await page.getByRole('button', { name: 'Send question' }).click();
  await expect(page.getByRole('log')).toContainText('Fixture model reply (3 messages)');
  // A fresh page has no owner session or token; the site guide must never use a private API.
  const guest = await page.context().newPage();
  const routes = [];
  guest.on('request', (r) => {
    if (r.url().includes('/api/')) routes.push(new URL(r.url()).pathname);
  });
  await guest.goto(origin + '/');
  await guest.getByRole('button', { name: 'Ask Bubbles' }).click();
  await expect(guest.getByRole('dialog')).toContainText('AI site guide');
  await guest.getByLabel('Your question for Bubbles').fill('How do I request a quote?');
  await guest.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(guest.getByRole('log')).toContainText('AI reply');
  await expect(guest.getByRole('log')).toContainText('Fixture model reply (1 messages)');
  expect(routes).not.toContain('/api/owner/assistant');
  await guest.close();
  await page.getByRole('button', { name: 'Connection & settings' }).click();
  await page.getByRole('button', { name: 'Remove provider connection' }).click();
  await page.getByRole('button', { name: 'Confirm removal and stop both AI chats' }).click();
  await expect(page.getByText(/No provider key is saved/)).toBeVisible();
});
