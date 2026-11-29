import { test, expect } from '@playwright/test';

const firstName = 'PreviewExample';
async function complete(page) {
  await page.locator('[name=firstName]').fill(firstName);
  await page.locator('[name=phone]').fill('2255550100');
  await page.locator('[name=area]').fill('Example town');
  await page.locator('[name=shifts][value=days]').check();
  await page.locator('[name=transportation]').selectOption('yes');
  await page.locator('[name=languages][value=en]').check();
}
function watch(page) {
  const requests = [];
  page.on('request', r => {
    if (/\/api\/|challenges\.cloudflare\.com|PreviewExample/.test(r.url()) || r.postData()?.includes(firstName))
      requests.push(r.url());
  });
  return requests;
}

test('Careers preview opens in place, reviews and edits, without submitting or storing answers', async ({ page }) => {
  const requests = watch(page);
  await page.goto('/apply#ref=' + 'a'.repeat(64));
  await expect(page).toHaveURL(/\/apply$/);
  await expect(page.getByText(/Preview only\. Try the application/)).toBeVisible();
  await expect(page.getByText(/do not need an employee referral code/)).toBeVisible();
  await expect(page.locator('[name=smsConsent],[name=referrer],[name=referralCode]')).toHaveCount(0);
  await page.getByRole('button', {name:'Español'}).click();
  await complete(page);
  await page.getByRole('button', {name:'Revisar solicitud'}).click();
  await expect(page.getByRole('heading', {name:'Revisa tu solicitud'})).toBeFocused();
  await expect(page.getByText(firstName)).toBeVisible();
  await expect(page.getByRole('button', {name:'Enviar solicitud'})).toHaveCount(0);
  await page.getByRole('button', {name:'Editar solicitud'}).click();
  await expect(page.locator('[name=firstName]')).toHaveValue(firstName);
  expect(await page.evaluate(() => JSON.stringify([localStorage,sessionStorage]))).not.toMatch(/PreviewExample|goodwork:intake/);
  await page.reload();
  await expect(page.locator('[name=firstName]')).toHaveValue('');
  expect(requests).toEqual([]);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled:false });
  test('native form submission cannot put answers in a URL or a POST', async ({ page }) => {
    const requests = watch(page);
    await page.goto('/apply');
    await complete(page);
    await page.getByRole('button', {name:'Review application'}).click();
    await expect(page).toHaveURL(/\/apply$/);
    expect(requests).toEqual([]);
  });
});
