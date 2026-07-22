import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDashboardMenu,
  buildMaintenanceMenu,
  buildSystemMenu,
  canOpenMaintenancePage,
  canUseSystemManagement,
  getRoleLabel,
  hasPermission,
  isSystemPage,
  PERMISSIONS,
} from './permissions.js';

const dashboardMenu = [
  { key: 'overview', name: '经营总览' },
  { key: 'delivery', name: '交付' },
];
const maintenanceMenu = [
  { key: 'target-maintenance', name: '目标维护', section: '计划/成本' },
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

test('员工只显示看板菜单，业务管理员只增加数据维护入口', () => {
  const employee = user('employee', {
    canAccessMaintenance: false,
    canManageAccounts: false,
    canBulkImport: false,
    canClearData: false,
  });
  const admin = user('admin', { canAccessMaintenance: true, canWriteBusinessData: true });

  assert.deepEqual(buildDashboardMenu(dashboardMenu, employee).map((item) => item.key), ['overview', 'delivery']);
  assert.deepEqual(buildDashboardMenu(dashboardMenu, admin).map((item) => item.key), ['overview', 'delivery', 'data-maintenance']);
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

test('维护侧栏只展示业务维护分组，系统治理独立到系统管理侧栏', () => {
  const superAdmin = user('super_admin', {
    canAccessMaintenance: true,
    canWriteBusinessData: true,
    canManageAccounts: true,
    canBulkImport: true,
    canClearData: true,
  });

  // 数据维护工作台不再混入系统治理页面，即使超管也只看到业务维护分组
  assert.deepEqual(
    buildMaintenanceMenu(maintenanceMenu, superAdmin).map((item) => item.key),
    ['dashboard-home', 'target-maintenance'],
  );
  assert.deepEqual(
    buildMaintenanceMenu(maintenanceMenu, superAdmin).map((item) => item.section),
    ['导航', '计划/成本'],
  );

  // 系统治理页面改由独立的“系统管理”侧栏展示
  assert.deepEqual(
    buildSystemMenu(superAdmin).map((item) => item.key),
    ['dashboard-home', 'admin-data', 'daily-data-correction', 'admin-accounts'],
  );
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
  assert.equal(canOpenMaintenancePage(admin, 'daily-data-correction'), false);
  assert.equal(canOpenMaintenancePage(admin, 'admin-data'), false);
  assert.equal(canOpenMaintenancePage(admin, 'admin-accounts'), false);
});

test('日数据修正只允许同时具备维护写入权限的超级管理员', () => {
  const adminWriter = user('admin', { canAccessMaintenance: true, canWriteBusinessData: true });
  const readonlySuperAdmin = user('super_admin', { canAccessMaintenance: true, canWriteBusinessData: false });
  const superAdminWriter = user('super_admin', { canAccessMaintenance: true, canWriteBusinessData: true });

  assert.equal(canOpenMaintenancePage(adminWriter, 'daily-data-correction'), false);
  assert.equal(canOpenMaintenancePage(readonlySuperAdmin, 'daily-data-correction'), false);
  assert.equal(canOpenMaintenancePage(superAdminWriter, 'daily-data-correction'), true);
  assert.deepEqual(buildMaintenanceMenu(maintenanceMenu, adminWriter).map((item) => item.key), ['dashboard-home', 'target-maintenance']);
  assert.deepEqual(buildSystemMenu(adminWriter).map((item) => item.key), ['dashboard-home']);
  assert.deepEqual(buildSystemMenu(readonlySuperAdmin).map((item) => item.key), ['dashboard-home']);
  assert.deepEqual(buildSystemMenu(superAdminWriter).map((item) => item.key), ['dashboard-home', 'daily-data-correction']);
  assert.equal(canUseSystemManagement(adminWriter), false);
  assert.equal(canUseSystemManagement(readonlySuperAdmin), false);
  assert.equal(canUseSystemManagement(superAdminWriter), true);
});

test('CEO 角色：超管变体——系统管理全开，仅维护台隐藏主数据与业务导入页', () => {
  const ceo = user('ceo', {
    canAccessMaintenance: true,
    canWriteBusinessData: true,
    canManageAccounts: true,
    canBulkImport: true,
    canClearData: true,
  });
  const fullMaintenanceMenu = [
    { key: 'update-monitor-maintenance', name: '数据更新看板' },
    { key: 'org-maintenance', name: '组织与人员' },
    { key: 'channel-maintenance', name: '渠道维护' },
    { key: 'target-maintenance', name: '目标与预期' },
    { key: 'cost-maintenance', name: '成本维护' },
    { key: 'customer-workbook-maintenance', name: '客户数据导入' },
    { key: 'presale-trial-maintenance', name: '试用数据导入' },
  ];

  // 主看板：CEO 与超管一样看到数据维护和系统管理两个入口。
  assert.deepEqual(
    buildDashboardMenu(dashboardMenu, ceo).map((item) => item.key),
    ['overview', 'delivery', 'data-maintenance', 'system-management'],
  );
  // 维护台：组织与人员/渠道维护/客户数据导入/试用数据导入 对 CEO 隐藏。
  assert.deepEqual(
    buildMaintenanceMenu(fullMaintenanceMenu, ceo).map((item) => item.key),
    ['dashboard-home', 'update-monitor-maintenance', 'target-maintenance', 'cost-maintenance'],
  );
  // 直接打开受限页也被拦截；可见页正常放行。
  assert.equal(canOpenMaintenancePage(ceo, 'org-maintenance'), false);
  assert.equal(canOpenMaintenancePage(ceo, 'channel-maintenance'), false);
  assert.equal(canOpenMaintenancePage(ceo, 'customer-workbook-maintenance'), false);
  assert.equal(canOpenMaintenancePage(ceo, 'presale-trial-maintenance'), false);
  assert.equal(canOpenMaintenancePage(ceo, 'target-maintenance'), true);
  assert.equal(canOpenMaintenancePage(ceo, 'cost-maintenance'), true);
  // 系统管理：CEO 与超管一致（全量数据/日数据修正/账户管理全开）。
  assert.equal(canUseSystemManagement(ceo), true);
  assert.deepEqual(
    buildSystemMenu(ceo).map((item) => item.key),
    ['dashboard-home', 'admin-data', 'daily-data-correction', 'admin-accounts'],
  );
  assert.equal(canOpenMaintenancePage(ceo, 'admin-data'), true);
  assert.equal(canOpenMaintenancePage(ceo, 'admin-accounts'), true);
  assert.equal(getRoleLabel('ceo'), 'CEO');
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
  const misconfiguredAdmin = user('admin', {
    canAccessMaintenance: true,
    canWriteBusinessData: true,
    canManageAccounts: true,
    canBulkImport: true,
    canClearData: true,
  });

  assert.equal(canUseSystemManagement(accountsOnly), true);
  assert.equal(canUseSystemManagement(bulkImportOnly), true);
  assert.equal(canUseSystemManagement(admin), false);
  assert.equal(canUseSystemManagement(writer), false);
  assert.equal(canUseSystemManagement(misconfiguredAdmin), false);
  assert.deepEqual(buildSystemMenu(misconfiguredAdmin).map((item) => item.key), ['dashboard-home']);
});
