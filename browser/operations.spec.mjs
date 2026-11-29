import { test, expect } from '@playwright/test';
async function signIn(page, role) {
  await page.getByRole('textbox', { name: /email|correo/i }).fill(role + '@example.test');
  await page.getByRole('button', { name: /Send sign-in link/ }).click();
  await expect(page.getByRole('main')).toContainText(/open the email link|Open it on this device/i);
  await page.goto('/owner/auth/callback?code=fixture-' + role);
}
test('phone QR waits for an authenticated worker and a deliberate completion; optional location stays off', async ({
  page,
}) => {
  const seen = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/crew/scan')) seen.push(r.postDataJSON());
  });
  await page.goto('/s/' + 'x'.repeat(43));
  await expect(page).toHaveURL(/\/crew\/login$/);
  await signIn(page, 'worker');
  await expect(page).toHaveURL(/\/crew\/scan$/);
  await expect(page.getByRole('main')).toContainText('No rastreamos tu recorrido');
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  expect(seen).toEqual([]);
  await page.getByRole('button', { name: /Record completed area/ }).click();
  await expect(page.locator('.scan-result')).toContainText('Registrado ✓ — East classroom');
  expect(seen).toEqual([{ location: null }]);
  expect(
    await page
      .context()
      .cookies()
      .then((c) => c.some((x) => x.name === 'lcj_scan')),
  ).toBe(false);
});
test('owner sees only masks, needs a reason and fresh sign-in; employee link uses fragment then a bearer body-only submission', async ({
  page,
}) => {
  await page.goto('/owner/login');
  await signIn(page, 'owner');
  await page.goto('/owner/onboarding');
  await expect(page.getByText(/••••0123/)).toBeVisible();
  const token = 'e'.repeat(43);
  await page.route('**/api/owner/onboarding/employee-link', (r) => r.fulfill({ json: { token } }));
  await page
    .getByRole('checkbox', { name: 'Employee driver license / ID / Licencia/ID del empleado' })
    .check();
  await page.getByRole('button', { name: /Issue one-time link/ }).click();
  const link = page.getByLabel(/Share privately/);
  await expect(link).toHaveValue(/\/onboard#token=/);
  const href = await link.inputValue();
  let requests = 0;
  await page.route('**/api/owner/onboarding/reveal', (r) => {
    requests++;
    expect(r.request().postDataJSON().reason).toBe('employee_requested');
    return r.fulfill({ status: 403, json: { error: 'step_up_required' } });
  });
  await page.getByRole('button', { name: /Reveal for 30 seconds/ }).click();
  expect(requests).toBe(0);
  await page.getByLabel('Reason / Motivo').selectOption('employee_requested');
  await page.getByRole('button', { name: /Reveal for 30 seconds/ }).click();
  await expect(page.getByRole('link', { name: /Sign in again by email/ })).toBeVisible();
  let writes = 0;
  await page.route('**/api/onboarding/employee*', (route) => {
    expect(route.request().url()).not.toContain('?');
    expect(route.request().headers().authorization).toBe('Bearer ' + token);
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: { fields: [{ key: 'employee_license', label: { en: 'Worker ID', es: 'ID laboral' } }] },
      });
    expect(route.request().postDataJSON()).toEqual({ values: { employee_license: 'TEST0123' } });
    writes++;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto(href);
  await expect(page).toHaveURL(/\/onboard$/);
  await expect(page.getByRole('main').locator('input')).toHaveCount(1);
  await page.getByLabel('Worker ID / ID laboral').fill('TEST0123');
  await page.getByRole('button', { name: /Submit once/ }).click();
  await expect(page.getByRole('status')).toContainText('Received securely');
  expect(writes).toBe(1);
  await expect(page.locator('input')).toHaveCount(0);
});

test('camera detector stops after decoding; declining location does not prevent completion', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.demoCamera = 0;
    window.demoGeo = 0;
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => {
        window.demoCamera++;
        return new MediaStream();
      },
    });
    HTMLMediaElement.prototype.play = async () => {};
    window.BarcodeDetector = class {
      async detect() {
        return [{ rawValue: location.origin + '/s/' + 'x'.repeat(43) }];
      }
    };
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {
      value: (_, deny) => {
        window.demoGeo++;
        deny({ code: 1 });
      },
    });
  });
  await page.goto('/crew/login');
  await signIn(page, 'worker');
  await page.getByRole('button', { name: /Scan area QR/ }).click();
  await expect(page.locator('video')).toBeHidden();
  await expect(page.getByRole('checkbox')).toBeVisible();
  expect(await page.evaluate(() => [window.demoCamera, window.demoGeo])).toEqual([1, 0]);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: /Record completed area/ }).click();
  await expect(page.locator('.scan-result')).toContainText('Registrado ✓');
  expect(await page.evaluate(() => window.demoGeo)).toBe(1);
});


test('approved test employee can find referrals after crew sign-in and share a one-use application link', async ({ page }) => {
  await page.goto('/crew/referrals');
  await page.getByRole('link', {name:'Sign in / Iniciar sesión'}).click();
  await expect(page).toHaveURL(/\/crew\/login$/);
  await signIn(page, 'worker');
  await page.getByRole('link', {name:/Employee referrals/}).click();
  await page.getByRole('button', {name:'Create invitation'}).click();
  const code = page.getByLabel('Code for manual entry');
  await expect(code).toHaveValue(/^[a-f0-9]{64}$/);
  const value = await code.inputValue();
  const link = await page.getByLabel('Invitation link').inputValue();
  expect(link).toBe('http://localhost:3100/apply#ref=' + value);
  await page.goto(link);
  await expect(page.locator('[name=referralCode]')).toHaveValue(value);
  await expect(page).toHaveURL(/\/apply$/);
});
