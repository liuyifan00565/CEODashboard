/*
 * 更新时间: 2026-07-30 10:00:00 CST
 * 更新内容: 账号「关联人员」下线，改为覆盖账户管理页的「可见页面」勾选与角色预设联动。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { isRolePreset, pageBlockedReason, PAGES, ROLE_PAGE_PRESETS } from '../lib/pageAccess.js';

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
  // 选中一个角色即把可见页面恢复成该角色预设。
  assert.match(pageSource, /updateDraft\(account\.id, \{ role, visiblePages: rolePreset\(role\) \}\)/);
  // 与预设一致时回存 null，账号继续跟随角色预设。
  assert.match(pageSource, /isRolePreset\(account\.role, account\.visiblePages\) \? null : account\.visiblePages/);
});

test('account management response carries accounts and the role capability table', () => {
  assert.match(authSource, /export async function fetchAccountManagement/);
  assert.match(authSource, /accounts: Array\.isArray\(body\.accounts\)/);
  assert.match(authSource, /roles: Array\.isArray\(body\.roles\)/);
  assert.doesNotMatch(authSource, /staff: Array\.isArray/);
});

test('the picker offers a whole-group toggle for maintenance and system pages', () => {
  assert.match(dialogSource, /function toggleGroup\(groupKey, checked\)/);
  assert.match(dialogSource, /\{allSelected \? '全不选' : '全选'\}/);
  // 整组全选只勾该角色撑得起来的页面。
  assert.match(dialogSource, /page\.group === groupKey && !pageBlockedReason\(page\.group, roleCapability\)/);
});

test('a role that cannot back a page group has those checkboxes disabled with a reason', () => {
  const employee = { canAccessMaintenance: false, isSystemAdmin: false };
  const admin = { canAccessMaintenance: true, isSystemAdmin: false };
  const superAdmin = { canAccessMaintenance: true, isSystemAdmin: true };

  assert.equal(pageBlockedReason('dashboard', employee), '');
  assert.match(pageBlockedReason('maintenance', employee), /数据维护权限/);
  assert.match(pageBlockedReason('system', admin), /超级管理员或 CEO/);
  assert.equal(pageBlockedReason('maintenance', admin), '');
  assert.equal(pageBlockedReason('system', superAdmin), '');
});

test('every role preset only names pages that exist in the registry', () => {
  const known = new Set(PAGES.map((page) => page.key));
  for (const [role, preset] of Object.entries(ROLE_PAGE_PRESETS)) {
    for (const key of preset) {
      assert.ok(known.has(key), `${role} 预设引用了不存在的页面：${key}`);
    }
    // 预设自身必须被认成预设，否则账户管理会把默认账号显示成「自定义」。
    assert.equal(isRolePreset(role, [...preset]), true);
  }
});
