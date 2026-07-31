/*
 * 更新时间: 2026-07-30 10:00:00 CST
 * 更新内容: 账号「关联人员」下线，改为覆盖账户管理页的「可见页面」勾选与角色预设联动。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { CUSTOM_ROLE, derivePermissions, isFixedRole, PAGES, ROLE_PAGE_PRESETS } from '../lib/pageAccess.js';

const pageSource = readFileSync(new URL('./AdminAccountsPage.jsx', import.meta.url), 'utf8');
const dialogSource = readFileSync(new URL('./PageAccessDialog.jsx', import.meta.url), 'utf8');
const authSource = readFileSync(new URL('../lib/auth.js', import.meta.url), 'utf8');

test('account management edits visible pages instead of a staff link', () => {
  assert.match(pageSource, /fetchAccountManagement/);
  // 只看组件实现，跳过文件头的变更说明。
  const body = pageSource.slice(pageSource.indexOf('import '));
  assert.doesNotMatch(body, /关联人员|staffId/);
  assert.match(pageSource, /<th>可见页面<\/th>/);
  assert.match(pageSource, /setPagesDialogAccountId/);
  // 换成固定角色即回到该角色预设，换成自定义时保留当前页面作为起点。
  assert.match(pageSource, /visiblePages: role === CUSTOM_ROLE \? visiblePages : rolePreset\(role\)/);
  // 角色与页面成组提交，服务端据此保证两者一致。
  assert.match(pageSource, /\{ role: account\.role, visiblePages: account\.visiblePages \}/);
  // 在弹窗里动页面会把固定角色顺手切成自定义。
  assert.match(pageSource, /onChange=\{\(visiblePages\) => updateDraft\(pagesDialogAccount\.id, \{ visiblePages, role: CUSTOM_ROLE \}\)\}/);
});

test('account management response carries just the accounts', () => {
  assert.match(authSource, /export async function fetchAccountManagement/);
  assert.match(authSource, /accounts: Array\.isArray\(body\.accounts\)/);
  assert.doesNotMatch(authSource, /staff: Array\.isArray|roles: Array\.isArray/);
});

test('the picker offers a whole-group toggle and never blocks a page', () => {
  assert.match(dialogSource, /function toggleGroup\(groupKey, checked\)/);
  assert.match(dialogSource, /\{allSelected \? '全不选' : '全选'\}/);
  // 自定义角色的权限由页面推导，所以不再有「这个角色勾不了这页」的禁选态。
  assert.doesNotMatch(dialogSource, /disabled=/);
  // 弹窗实时展示这套勾选换来的权限。
  assert.match(dialogSource, /derivePermissions\(selected\)/);
  assert.match(dialogSource, /自定义角色由此得到的权限/);
});

test('CEO is no longer a role and 自定义 is', () => {
  assert.doesNotMatch(pageSource, /value: 'ceo'/);
  assert.match(pageSource, /\{ value: CUSTOM_ROLE, label: '自定义' \}/);
  assert.equal(isFixedRole(CUSTOM_ROLE), false);
  // 原 CEO 角色的页面组合仍然配得出来，只是现在是一个自定义账号。
  const ceoPages = ['overview', 'compute', 'delivery', 'current-customers',
    'update-monitor-maintenance', 'target-maintenance', 'cost-maintenance',
    'admin-data', 'admin-accounts'];
  assert.deepEqual(derivePermissions(ceoPages), {
    canWriteBusinessData: true,
    canAccessMaintenance: true,
    canManageAccounts: true,
    canBulkImport: true,
    canClearData: true,
  });
});

test('every role preset only names pages that exist in the registry', () => {
  const known = new Set(PAGES.map((page) => page.key));
  for (const [role, preset] of Object.entries(ROLE_PAGE_PRESETS)) {
    for (const key of preset) {
      assert.ok(known.has(key), `${role} 预设引用了不存在的页面：${key}`);
    }
  }
});
