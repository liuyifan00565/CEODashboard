/*
 * 更新时间: 2026-07-30 10:00:00 CST
 * 更新内容: 菜单可见性改由账号的可见页面清单驱动，用例同步覆盖角色预设与自定义清单两条路径。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDashboardMenu,
  buildMaintenanceMenu,
  buildSystemMenu,
  canOpenMaintenancePage,
  canUseMaintenance,
  canUseSystemManagement,
  getRoleLabel,
  hasPermission,
  ROLE_LABELS,
  isPageVisible,
  isSystemPage,
  PERMISSIONS,
} from './permissions.js';
import { CUSTOM_ROLE, derivePermissions, ROLE_PAGE_PRESETS } from './pageAccess.js';

const dashboardMenu = [
  { key: 'overview', name: '经营总览' },
  { key: 'delivery', name: '交付' },
];
const maintenanceMenu = [
  { key: 'target-maintenance', name: '目标维护', section: '计划/成本' },
];
const fullMaintenanceMenu = [
  { key: 'update-monitor-maintenance', name: '数据更新看板' },
  { key: 'org-maintenance', name: '组织与人员' },
  { key: 'channel-maintenance', name: '渠道维护' },
  { key: 'target-maintenance', name: '目标与预期' },
  { key: 'cost-maintenance', name: '成本维护' },
  { key: 'presale-trial-maintenance', name: '试用数据导入' },
];

/** 默认按角色预设展开可见页面；传 visiblePages 覆盖成自定义清单。 */
function user(role, permissions, visiblePages) {
  return { role, permissions, visiblePages: visiblePages ?? [...(ROLE_PAGE_PRESETS[role] ?? [])] };
}

const SUPER_ADMIN_PERMISSIONS = {
  canAccessMaintenance: true,
  canWriteBusinessData: true,
  canManageAccounts: true,
  canBulkImport: true,
  canClearData: true,
};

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

  assert.deepEqual(
    buildDashboardMenu(dashboardMenu, maintenanceMenu, employee).map((item) => item.key),
    ['overview', 'delivery'],
  );
  assert.deepEqual(
    buildDashboardMenu(dashboardMenu, maintenanceMenu, admin).map((item) => item.key),
    ['overview', 'delivery', 'data-maintenance'],
  );
  assert.deepEqual(buildMaintenanceMenu(maintenanceMenu, employee).map((item) => item.key), ['dashboard-home']);
});

test('未勾选的页面既不进菜单，也不能直接打开', () => {
  // 管理员角色本身有维护权限，但账号只勾了成本维护这一页。
  const restricted = user('admin', { canAccessMaintenance: true, canWriteBusinessData: true },
    ['overview', 'cost-maintenance']);

  assert.equal(isPageVisible(restricted, 'overview'), true);
  assert.equal(isPageVisible(restricted, 'delivery'), false);
  assert.deepEqual(
    buildDashboardMenu(dashboardMenu, fullMaintenanceMenu, restricted).map((item) => item.key),
    ['overview', 'data-maintenance'],
  );
  assert.deepEqual(
    buildMaintenanceMenu(fullMaintenanceMenu, restricted).map((item) => item.key),
    ['dashboard-home', 'cost-maintenance'],
  );
  assert.equal(canOpenMaintenancePage(restricted, 'cost-maintenance'), true);
  assert.equal(canOpenMaintenancePage(restricted, 'target-maintenance'), false);
});

test('一个维护页都没勾的账号不露出数据维护入口', () => {
  const dashboardOnly = user('admin', { canAccessMaintenance: true, canWriteBusinessData: true },
    ['overview', 'delivery']);

  assert.equal(canUseMaintenance(dashboardOnly, fullMaintenanceMenu), false);
  assert.deepEqual(
    buildDashboardMenu(dashboardMenu, fullMaintenanceMenu, dashboardOnly).map((item) => item.key),
    ['overview', 'delivery'],
  );
});

test('页面在清单里但角色没有维护权限时依然打不开', () => {
  const employeeWithMaintenancePage = user('employee', { canAccessMaintenance: false },
    ['overview', 'cost-maintenance']);

  assert.equal(isPageVisible(employeeWithMaintenancePage, 'cost-maintenance'), true);
  assert.equal(canOpenMaintenancePage(employeeWithMaintenancePage, 'cost-maintenance'), false);
});

test('超管主看板侧栏只多一个系统管理入口，不直接展开系统子页面', () => {
  const superAdmin = user('super_admin', SUPER_ADMIN_PERMISSIONS);
  const keys = buildDashboardMenu(dashboardMenu, maintenanceMenu, superAdmin).map((item) => item.key);

  assert.deepEqual(keys, ['overview', 'delivery', 'data-maintenance', 'system-management']);
  assert.equal(canUseSystemManagement(superAdmin), true);
});

test('维护侧栏只展示业务维护分组，系统治理独立到系统管理侧栏', () => {
  const superAdmin = user('super_admin', SUPER_ADMIN_PERMISSIONS);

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
    ['dashboard-home', 'admin-data', 'admin-accounts'],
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
  assert.equal(canOpenMaintenancePage(admin, 'admin-data'), false);
  assert.equal(canOpenMaintenancePage(admin, 'admin-accounts'), false);
});

test('自定义角色：逐页勾选，权限位由页面推导', () => {
  // 原 CEO 角色的等价配置：全部看板 + 三个维护页 + 两个系统页。
  const ceoPages = [
    'overview', 'compute', 'delivery', 'current-customers',
    'update-monitor-maintenance', 'target-maintenance', 'cost-maintenance',
    'admin-data', 'admin-accounts',
  ];
  const ceo = { role: CUSTOM_ROLE, visiblePages: ceoPages, permissions: derivePermissions(ceoPages) };

  // 主看板：数据维护和系统管理两个入口都在。
  assert.deepEqual(
    buildDashboardMenu(dashboardMenu, fullMaintenanceMenu, ceo).map((item) => item.key),
    ['overview', 'delivery', 'data-maintenance', 'system-management'],
  );
  // 维护台：只有勾上的三个维护页。
  assert.deepEqual(
    buildMaintenanceMenu(fullMaintenanceMenu, ceo).map((item) => item.key),
    ['dashboard-home', 'update-monitor-maintenance', 'target-maintenance', 'cost-maintenance'],
  );
  assert.equal(canOpenMaintenancePage(ceo, 'org-maintenance'), false);
  assert.equal(canOpenMaintenancePage(ceo, 'channel-maintenance'), false);
  assert.equal(canOpenMaintenancePage(ceo, 'presale-trial-maintenance'), false);
  assert.equal(canOpenMaintenancePage(ceo, 'target-maintenance'), true);
  assert.equal(canOpenMaintenancePage(ceo, 'cost-maintenance'), true);
  // 系统管理：勾了这两页就进得去，权限位由页面推导出来。
  assert.equal(canUseSystemManagement(ceo), true);
  assert.deepEqual(
    buildSystemMenu(ceo).map((item) => item.key),
    ['dashboard-home', 'admin-data', 'admin-accounts'],
  );
  assert.equal(getRoleLabel(CUSTOM_ROLE), '自定义');
});

test('自定义角色只勾看板页时拿不到任何写权限', () => {
  const pages = ['overview', 'compute'];
  const viewer = { role: CUSTOM_ROLE, visiblePages: pages, permissions: derivePermissions(pages) };

  assert.equal(hasPermission(viewer, PERMISSIONS.ACCESS_MAINTENANCE), false);
  assert.equal(hasPermission(viewer, PERMISSIONS.WRITE_BUSINESS_DATA), false);
  assert.equal(canUseMaintenance(viewer, fullMaintenanceMenu), false);
  assert.equal(canUseSystemManagement(viewer), false);
  assert.deepEqual(
    buildDashboardMenu(dashboardMenu, fullMaintenanceMenu, viewer).map((item) => item.key),
    ['overview'],
  );
});

test('CEO 不再是角色', () => {
  assert.equal(Object.hasOwn(ROLE_LABELS, 'ceo'), false);
  assert.equal(getRoleLabel('ceo'), '未知角色');
  // 未知角色默认无权限，也拿不到任何页面。
  assert.equal(hasPermission({ role: 'ceo', permissions: { canAccessMaintenance: true } }, PERMISSIONS.ACCESS_MAINTENANCE), false);
});

test('isSystemPage 只认系统管理页面', () => {
  assert.equal(isSystemPage('admin-data'), true);
  assert.equal(isSystemPage('admin-accounts'), true);
  assert.equal(isSystemPage('target-maintenance'), false);
});

test('系统管理侧栏按全量数据、账户管理排序', () => {
  const superAdmin = user('super_admin', SUPER_ADMIN_PERMISSIONS);
  const keys = buildSystemMenu(superAdmin).map((item) => item.key);

  assert.deepEqual(keys, ['dashboard-home', 'admin-data', 'admin-accounts']);
});

test('canUseSystemManagement 对任一已授权系统页面成立', () => {
  const accountsOnly = user('super_admin', { canManageAccounts: true, canBulkImport: false, canClearData: false });
  const bulkImportOnly = user('super_admin', { canManageAccounts: false, canBulkImport: true, canClearData: false });
  const admin = user('admin', { canAccessMaintenance: true, canManageAccounts: false, canBulkImport: false, canClearData: false });
  const writer = user('admin', { canAccessMaintenance: true, canWriteBusinessData: true, canManageAccounts: false, canBulkImport: false, canClearData: false });
  const misconfiguredAdmin = user('admin', SUPER_ADMIN_PERMISSIONS);
  // 系统页被取消勾选的超管：角色权限还在，但入口和页面都关掉了。
  const superAdminWithoutSystemPages = user('super_admin', SUPER_ADMIN_PERMISSIONS,
    ['overview', 'compute', 'delivery', 'current-customers']);

  assert.equal(canUseSystemManagement(accountsOnly), true);
  assert.equal(canUseSystemManagement(bulkImportOnly), true);
  assert.equal(canUseSystemManagement(admin), false);
  assert.equal(canUseSystemManagement(writer), false);
  assert.equal(canUseSystemManagement(misconfiguredAdmin), false);
  assert.equal(canUseSystemManagement(superAdminWithoutSystemPages), false);
  assert.deepEqual(buildSystemMenu(misconfiguredAdmin).map((item) => item.key), ['dashboard-home']);
});
