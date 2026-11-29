import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const origin='https://127.0.0.1:3102';
test.beforeEach(async ({ context }) => {
  await context.route('**/*', async route => {
    const url=new URL(route.request().url());
    if (url.origin===origin) {
      const response=await route.fetch({url:route.request().url().replace(/^https:/,'http:'),maxRedirects:0});
      return route.fulfill({response});
    }
    if (url.origin==='https://challenges.cloudflare.com') return route.fulfill({contentType:'application/javascript',body:
      `window.turnstile={render:(el,o)=>{o.callback('browser-fixture');return 'w'},reset:()=>{},remove:()=>{}};`});
    return route.abort();
  });
});

test('production Careers → Spanish review → receipt, without opening quotes or collecting SMS permissions', async ({page}) => {
  const posts=[]; page.on('request',r=>{if(r.method()==='POST' && r.url().startsWith(origin+'/api/')) posts.push(r.url());});
  await page.goto('/?lang=es'); await page.getByRole('link',{name:'Solicitud de empleo',exact:true}).click();
  await expect(page.getByText('Antes de enviar tu solicitud')).toBeVisible();
  await expect(page.getByText('No necesitas un código de recomendación de un empleado para solicitar empleo.')).toBeVisible();
  expect(await page.content()).not.toMatch(/fixture-hiring-service|fixture-ops-service|separate-ops-fixture/);
  await page.getByText('Privacidad y contacto',{exact:true}).click();
  await expect(page.getByRole('link',{name:'careers@example.test'})).toHaveAttribute('href','mailto:careers@example.test');
  await expect(page.getByText(/solo datos ficticios/)).toHaveCount(0);
  await expect(page.locator('[name=smsConsent],[name=referrer],[name=referralCode]')).toHaveCount(0);
  await page.locator('[name=firstName]').fill('Ejemplo'); await page.locator('[name=phone]').fill('2255550100');
  await page.locator('[name=area]').fill('Ejemplo'); await page.locator('[name=shifts][value=nights]').check();
  await page.locator('[name=transportation]').selectOption('yes'); await page.locator('[name=languages][value=es]').check();
  await page.getByRole('button',{name:'Revisar solicitud'}).click(); expect(posts).toEqual([]);
  await expect(page.getByRole('heading',{name:'Revisa tu solicitud'})).toBeFocused();
  expect((await new AxeBuilder({page}).include('main').analyze()).violations).toEqual([]);
  await page.getByRole('button',{name:'Enviar solicitud'}).click(); await expect(page.getByRole('status')).toContainText('Recibimos tu solicitud');
  expect(posts).toEqual([origin+'/api/hiring/apply']);
  await page.goto('/quote'); await expect(page.locator('[name=email]')).toHaveCount(0);
  await expect(page.getByText(/It does not send a request/).first()).toBeVisible();
});

test('production owner access opens only the hiring desk; an unapproved password cannot read applications', async ({page, request}) => {
  const providerCalls=[];
  await page.route('https://lcj-browser-fixture.supabase.co/**',route=>{
    expect(route.request().headers().apikey).toBe('sb_publishable_hiring');
    providerCalls.push(new URL(route.request().url()).pathname);
    return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:'invalid_grant',error_description:'Invalid login credentials'})});
  });
  // Verify redirects over the loopback transport before opening the secure browser origin.
  for (const [from,to] of [['/owner','/owner/login'],['/owner/login','/owner/hiring']]) {
    const res = await request.get('http://127.0.0.1:3102'+from,{maxRedirects:0});
    expect(res.status()).toBe(307); expect(res.headers().location).toBe(to);
  }
  await page.goto('/owner/hiring');
  await expect(page.getByRole('heading',{name:'Hiring inbox.'})).toBeVisible();
  await expect(page.getByText(/Send sign-in link/)).toHaveCount(0); expect(providerCalls).toEqual([]);
  await page.getByLabel('Business email').fill('tester@example.test'); await page.getByLabel('Password',{exact:true}).fill('synthetic-only');
  await page.getByRole('button',{name:'Continue to device verification'}).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Could not complete the request');
  await expect(page.getByLabel('Password',{exact:true})).toHaveValue('');
  expect(providerCalls).toEqual(['/auth/v1/token']); await expect(page.locator('.hiring-entry')).toHaveCount(0);
  expect(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes('hiring')))).toEqual([]);
});
