import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { brand, legacyPitchName } from '../lib/brand.mjs';
import { defaultPalette } from '../lib/brand-palette.mjs';

test('public and historic pitch identities remain separate', () => {
  assert.equal(brand.name, 'Louisiana Commercial Janitor');
  assert.equal(brand.motto, 'Our People Are Our Assets');
  assert.equal(legacyPitchName, 'Clean King');
});

test('historic pitch palette includes every CSS token it uses', async () => {
  const css = await readFile(new URL('../app/pitch/pitch.css', import.meta.url), 'utf8');
  for (const [, token] of css.matchAll(/var\((--color-[0-9a-f]+)\)/g)) {
    assert.ok(defaultPalette[token], `missing ${token}`);
  }
});
