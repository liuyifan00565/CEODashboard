/*
 * 更新时间: 2026-07-30 10:00:00 CST
 * 更新内容: 覆盖可见页面清单的归一化、存储格式与角色预设回落。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { MAINTENANCE_MENU, MENU } from '../data/mock.js';
import {
  CUSTOM_ROLE,
  derivePermissions,
  isFixedRole,
  normalizePageKeys,
  PAGES,
  pageGroup,
  pageKeysInGroup,
  parseVisiblePages,
  resolvePermissions,
  resolveVisiblePages,
  ROLE_PAGE_PRESETS,
  serializeVisiblePages,
} from './pageAccess.js';

test('the registry covers every navigable dashboard and maintenance page', () => {
  const registered = new Set(PAGES.map((page) => page.key));
  for (const item of MENU) {
    assert.ok(registered.has(item.key), `主看板菜单页缺少页面登记：${item.key}`);
  }
  for (const item of MAINTENANCE_MENU.filter((entry) => !entry.hidden)) {
    assert.ok(registered.has(item.key), `数据维护菜单页缺少页面登记：${item.key}`);
  }
  // 隐藏页不进清单：用户导航不到，也就不需要单独授权。
  assert.equal(registered.has('delivery-maintenance'), false);
});

test('normalization drops unknown keys, dedupes, and restores registry order', () => {
  assert.deepEqual(
    normalizePageKeys(['admin-data', 'overview', 'overview', 'nope', 'compute']),
    ['overview', 'compute', 'admin-data'],
  );
  assert.deepEqual(normalizePageKeys([]), []);
  assert.deepEqual(normalizePageKeys(null), []);
});

test('a null column means "follow the role preset", an empty string means "no pages"', () => {
  assert.equal(parseVisiblePages(null), null);
  assert.equal(parseVisiblePages(undefined), null);
  assert.deepEqual(parseVisiblePages(''), []);
  assert.deepEqual(parseVisiblePages('compute,overview'), ['overview', 'compute']);

  assert.deepEqual(resolveVisiblePages('employee', null), [...ROLE_PAGE_PRESETS.employee]);
  assert.deepEqual(resolveVisiblePages('employee', []), []);
  assert.deepEqual(resolveVisiblePages('unknown-role', null), []);
});

test('serialization round-trips through the comma separated column', () => {
  assert.equal(serializeVisiblePages(null), null);
  assert.equal(serializeVisiblePages([]), '');
  assert.equal(serializeVisiblePages(['compute', 'overview']), 'overview,compute');
  assert.deepEqual(
    parseVisiblePages(serializeVisiblePages([...ROLE_PAGE_PRESETS.admin])),
    [...ROLE_PAGE_PRESETS.admin],
  );
});

test('fixed roles carry a preset, the custom role does not', () => {
  assert.equal(isFixedRole('super_admin'), true);
  assert.equal(isFixedRole('admin'), true);
  assert.equal(isFixedRole('employee'), true);
  assert.equal(isFixedRole(CUSTOM_ROLE), false);
  assert.equal(isFixedRole('ceo'), false);
  assert.equal(ROLE_PAGE_PRESETS[CUSTOM_ROLE], undefined);
  // 自定义账号没有预设可回落：清单为空就是什么都看不到。
  assert.deepEqual(resolveVisiblePages(CUSTOM_ROLE, null), []);
});

test('custom permissions are derived from the pages that are ticked', () => {
  assert.deepEqual(derivePermissions([]), {
    canWriteBusinessData: false,
    canAccessMaintenance: false,
    canManageAccounts: false,
    canBulkImport: false,
    canClearData: false,
  });
  // 任一维护页 → 进得去维护台并能写业务数据。
  const maintenance = derivePermissions(['overview', 'cost-maintenance']);
  assert.equal(maintenance.canAccessMaintenance, true);
  assert.equal(maintenance.canWriteBusinessData, true);
  assert.equal(maintenance.canBulkImport, false);
  // 全量数据管理 → 导入 + 清空；账户管理 → 管账号。两者互不牵连。
  const bulk = derivePermissions(['admin-data']);
  assert.deepEqual([bulk.canBulkImport, bulk.canClearData, bulk.canManageAccounts], [true, true, false]);
  const accounts = derivePermissions(['admin-accounts']);
  assert.deepEqual([accounts.canBulkImport, accounts.canClearData, accounts.canManageAccounts], [false, false, true]);
  // 看板页不带来任何写权限。
  assert.deepEqual(Object.values(derivePermissions(pageKeysInGroup('dashboard'))), [false, false, false, false, false]);
  // 未知页面键在推导前就被丢掉。
  assert.deepEqual(derivePermissions(['no-such-page']), derivePermissions([]));
});

test('resolvePermissions only overrides the flags for the custom role', () => {
  const roleFlags = { canWriteBusinessData: true, canAccessMaintenance: true, canManageAccounts: true, canBulkImport: true, canClearData: true };
  assert.deepEqual(resolvePermissions('admin', roleFlags, ['overview']), roleFlags);
  assert.deepEqual(resolvePermissions(CUSTOM_ROLE, roleFlags, ['overview']), derivePermissions(['overview']));
});

test('presets widen from employee to super admin without gaps', () => {
  assert.deepEqual([...ROLE_PAGE_PRESETS.employee], pageKeysInGroup('dashboard'));
  assert.deepEqual(
    [...ROLE_PAGE_PRESETS.admin],
    [...pageKeysInGroup('dashboard'), ...pageKeysInGroup('maintenance')],
  );
  assert.deepEqual([...ROLE_PAGE_PRESETS.super_admin], PAGES.map((page) => page.key));
  assert.deepEqual(Object.keys(ROLE_PAGE_PRESETS), ['super_admin', 'admin', 'employee']);
});

test('page groups resolve for known keys only', () => {
  assert.equal(pageGroup('overview'), 'dashboard');
  assert.equal(pageGroup('cost-maintenance'), 'maintenance');
  assert.equal(pageGroup('admin-accounts'), 'system');
  assert.equal(pageGroup('delivery-maintenance'), null);
});
