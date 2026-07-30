/*
 * 更新时间: 2026-07-30 10:00:00 CST
 * 更新内容: 覆盖可见页面清单的归一化、存储格式与角色预设回落。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { MAINTENANCE_MENU, MENU } from '../data/mock.js';
import {
  isRolePreset,
  normalizePageKeys,
  PAGES,
  pageGroup,
  pageKeysInGroup,
  parseVisiblePages,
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
    parseVisiblePages(serializeVisiblePages([...ROLE_PAGE_PRESETS.ceo])),
    [...ROLE_PAGE_PRESETS.ceo],
  );
});

test('role presets map to page setups and anything else is custom', () => {
  assert.equal(isRolePreset('admin', [...ROLE_PAGE_PRESETS.admin]), true);
  // 顺序不同但集合相同仍算预设：归一化会把清单排回登记顺序。
  assert.equal(isRolePreset('employee', [...ROLE_PAGE_PRESETS.employee].reverse()), true);
  assert.equal(isRolePreset('employee', ['overview']), false);
  assert.equal(isRolePreset('admin', [...ROLE_PAGE_PRESETS.admin, 'admin-data']), false);
  assert.equal(isRolePreset('unknown-role', []), false);
});

test('presets widen from employee to super admin without gaps', () => {
  assert.deepEqual([...ROLE_PAGE_PRESETS.employee], pageKeysInGroup('dashboard'));
  assert.deepEqual(
    [...ROLE_PAGE_PRESETS.admin],
    [...pageKeysInGroup('dashboard'), ...pageKeysInGroup('maintenance')],
  );
  assert.deepEqual([...ROLE_PAGE_PRESETS.super_admin], PAGES.map((page) => page.key));
  // CEO 是超管的经营视角变体：系统管理全开，只少主数据与业务导入页。
  const ceo = new Set(ROLE_PAGE_PRESETS.ceo);
  for (const key of pageKeysInGroup('system')) assert.ok(ceo.has(key), `CEO 预设应包含系统页：${key}`);
  for (const key of ['org-maintenance', 'channel-maintenance', 'presale-trial-maintenance']) {
    assert.equal(ceo.has(key), false, `CEO 预设不应包含：${key}`);
  }
});

test('page groups resolve for known keys only', () => {
  assert.equal(pageGroup('overview'), 'dashboard');
  assert.equal(pageGroup('cost-maintenance'), 'maintenance');
  assert.equal(pageGroup('admin-accounts'), 'system');
  assert.equal(pageGroup('delivery-maintenance'), null);
});
