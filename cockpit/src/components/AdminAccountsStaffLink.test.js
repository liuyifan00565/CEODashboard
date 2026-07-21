import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const pageSource = readFileSync(new URL('./AdminAccountsPage.jsx', import.meta.url), 'utf8');
const authSource = readFileSync(new URL('../lib/auth.js', import.meta.url), 'utf8');

test('account management exposes an optional one-to-one staff link on create and update', () => {
  assert.match(pageSource, /fetchAccountManagement/);
  assert.match(pageSource, /关联人员（可选）/);
  assert.match(pageSource, /staffId: account\.staffId \|\| null/);
  assert.match(pageSource, /staffId: createDraft\.staffId \|\| null/);
  assert.match(pageSource, /person\.linkedAccountId == null/);
});

test('account management response retains both accounts and staff directory', () => {
  assert.match(authSource, /export async function fetchAccountManagement/);
  assert.match(authSource, /accounts: Array\.isArray\(body\.accounts\)/);
  assert.match(authSource, /staff: Array\.isArray\(body\.staff\)/);
});
