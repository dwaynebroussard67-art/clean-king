import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('owner surfaces remain strictly English-only without Spanish copy or language switch', async () => {
  const ownerInbox = await readFile(new URL('../app/owner/page.js', import.meta.url), 'utf8');
  for (const english of [
    'Access not approved.', 'Intake inbox.', 'The inbox could not be loaded.',
    'Applications', 'Quote requests', 'Employee invitation:',
    'Professional cleaning experience:', 'Hire & start onboarding',
    'Onboarding tasks are unavailable.', 'Waiting to retry', 'Older ',
  ]) assert.ok(ownerInbox.includes(english), `expected English copy: ${english}`);

  for (const spanish of [
    'Acceso no aprobado.', 'Bandeja de solicitudes.', 'No se pudo cargar la bandeja.',
    'Solicitudes de empleo', 'Solicitudes de presupuesto', 'Invitación de empleado:',
    'Te damos la bienvenida.', 'Días',
  ]) assert.ok(!ownerInbox.includes(spanish), `unexpected Spanish copy on owner inbox: ${spanish}`);

  assert.match(ownerInbox, /showLanguageSwitch=\{false\}/);
  assert.match(ownerInbox, /function shiftLabel\(value\) \{ return \(\{ days: 'Days'/);

  const loginPage = await readFile(new URL('../app/owner/login/page.js', import.meta.url), 'utf8');
  assert.ok(!loginPage.includes('Te damos la bienvenida'));
  assert.match(loginPage, /showLanguageSwitch=\{false\}/);
});
