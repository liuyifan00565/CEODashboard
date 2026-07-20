import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDashboardMenu,
  buildMaintenanceMenu,
  buildSystemMenu,
  canOpenMaintenancePage,
  canUseSystemManagement,
  hasPermission,
  isSystemPage,
  PERMISSIONS,
} from './permissions.js';

const dashboardMenu = [
  { key: 'overview', name: '经营总览' },
  { key: 'delivery', name: '交付' },
];
const maintenanceMenu = [
  { key: 'target-maintenance', name: '目标维护' },
];

function user(role, permissions) {
  return { role, permissions };
}

test('权限判断仅接受严格 true，未知角色默认无权限', () => {
  assert.equal(hasPermission(user('employee', { canAccessMaintenance: false }), PERMISSIONS.ACCESS_MAINTENANCE), false);
  assert.equal(hasPermission(user('employee', { canAccessMaintenance: 1 }), PERMISSIONS.ACCESS_MAINTENANCE), false);
  assert.equal(hasPermission(user('unknown', {}), PERMISSIONS.ACCESS_MAINTENANCE), false);
  assert.equal(hasPermission(user('unknown', { canAccessMaintenance: true }), PERMISSIONS.ACCESS_MAINTENANCE), false);
  assert.equal(hasPermission(user('admin', { canAccessMaintenance: true }), PERMISSIONS.ACCESS_MAINTENANCE), true);
});

test('员工只显示看板菜单，具备维护写入权限的管理员显示数据维护和系统管理', () => {
  const employee = user('employee', {
    canAccessMaintenance: false,
    canManageAccounts: false,
    canBulkImport: false,
    canClearData: false,
  });
  const admin = user('admin', { canAccessMaintenance: true, canWriteBusinessData: true });

  assert.deepEqual(buildDashboardMenu(dashboardMenu, employee).map((item) => item.key), ['overview', 'delivery']);
  assert.deepEqual(buildDashboardMenu(dashboardMenu, admin).map((item) => item.key), ['overview', 'delivery', 'data-maintenance', 'system-management']);
  assert.deepEqual(buildMaintenanceMenu(maintenanceMenu, employee).map((item) => item.key), ['dashboard-home']);
});

test('超管主看板侧栏只多一个系统管理入口，不直接展开系统子页面', () => {
  const superAdmin = user('super_admin', {
    canAccessMaintenance: true,
    canWriteBusinessData: true,
    canManageAccounts: true,
    canBulkImport: true,
    canClearData: true,
  });
  const keys = buildDashboardMenu(dashboardMenu, superAdmin).map((item) => item.key);

  assert.deepEqual(keys, ['overview', 'delivery', 'data-maintenance', 'system-management']);
  assert.equal(canUseSystemManagement(superAdmin), true);
});

test('维护侧栏不再重复展示已收进系统管理入口的页面', () => {
  const superAdmin = user('super_admin', {
    canAccessMaintenance: true,
    canWriteBusinessData: true,
    canManageAccounts: true,
    canBulkImport: true,
    canClearData: true,
  });
  const keys = buildMaintenanceMenu(maintenanceMenu, superAdmin).map((item) => item.key);

  assert.deepEqual(keys, ['dashboard-home', 'target-maintenance']);
  assert.equal(canOpenMaintenancePage(superAdmin, 'admin-data'), true);
  assert.equal(canOpenMaintenancePage(superAdmin, 'admin-accounts'), true);
});

test('普通管理员不能打开超管页', () => {
  const admin = user('admin', {
    canAccessMaintenance: true,
    canWriteBusinessData: true,
    canManageAccounts: false,
    canBulkImport: false,
    canClearData: false,
  });

  assert.equal(canOpenMaintenancePage(admin, 'target-maintenance'), true);
  assert.equal(canOpenMaintenancePage(admin, 'daily-data-correction'), true);
  assert.equal(canOpenMaintenancePage(admin, 'admin-data'), false);
  assert.equal(canOpenMaintenancePage(admin, 'admin-accounts'), false);
});

test('系统管理中的日数据修正同时要求维护访问和业务写入权限', () => {
  const readonlyAdmin = user('admin', { canAccessMaintenance: true, canWriteBusinessData: false });
  const writeOnlyAdmin = user('admin', { canAccessMaintenance: false, canWriteBusinessData: true });
  const writer = user('admin', { canAccessMaintenance: true, canWriteBusinessData: true });

  assert.equal(canOpenMaintenancePage(readonlyAdmin, 'daily-data-correction'), false);
  assert.equal(canOpenMaintenancePage(writeOnlyAdmin, 'daily-data-correction'), false);
  assert.equal(canOpenMaintenancePage(writer, 'daily-data-correction'), true);
  assert.deepEqual(buildMaintenanceMenu(maintenanceMenu, readonlyAdmin).map((item) => item.key), ['dashboard-home', 'target-maintenance']);
  assert.deepEqual(buildMaintenanceMenu(maintenanceMenu, writer).map((item) => item.key), ['dashboard-home', 'target-maintenance']);
  assert.deepEqual(buildSystemMenu(readonlyAdmin).map((item) => item.key), ['dashboard-home']);
  assert.deepEqual(buildSystemMenu(writeOnlyAdmin).map((item) => item.key), ['dashboard-home']);
  assert.deepEqual(buildSystemMenu(writer).map((item) => item.key), ['dashboard-home', 'daily-data-correction']);
  assert.equal(canUseSystemManagement(readonlyAdmin), false);
  assert.equal(canUseSystemManagement(writeOnlyAdmin), false);
  assert.equal(canUseSystemManagement(writer), true);
});

test('isSystemPage 只认系统管理页面', () => {
  assert.equal(isSystemPage('admin-data'), true);
  assert.equal(isSystemPage('daily-data-correction'), true);
  assert.equal(isSystemPage('admin-accounts'), true);
  assert.equal(isSystemPage('target-maintenance'), false);
});

test('系统管理侧栏按全量数据、日数据修正、账户管理排序', () => {
  const superAdmin = user('super_admin', {
    canAccessMaintenance: true,
    canWriteBusinessData: true,
    canManageAccounts: true,
    canBulkImport: true,
    canClearData: true,
  });
  const keys = buildSystemMenu(superAdmin).map((item) => item.key);

  assert.deepEqual(keys, ['dashboard-home', 'admin-data', 'daily-data-correction', 'admin-accounts']);
});

test('canUseSystemManagement 对任一已授权系统页面成立', () => {
  const accountsOnly = user('super_admin', { canManageAccounts: true, canBulkImport: false, canClearData: false });
  const bulkImportOnly = user('super_admin', { canManageAccounts: false, canBulkImport: true, canClearData: false });
  const admin = user('admin', { canAccessMaintenance: true, canManageAccounts: false, canBulkImport: false, canClearData: false });
  const writer = user('admin', { canAccessMaintenance: true, canWriteBusinessData: true, canManageAccounts: false, canBulkImport: false, canClearData: false });

  assert.equal(canUseSystemManagement(accountsOnly), true);
  assert.equal(canUseSystemManagement(bulkImportOnly), true);
  assert.equal(canUseSystemManagement(admin), false);
  assert.equal(canUseSystemManagement(writer), true);
});
