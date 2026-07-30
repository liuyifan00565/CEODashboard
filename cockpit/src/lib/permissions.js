/*
 * 更新时间: 2026-07-30 14:00:00 CST
 * 更新内容: CEO 角色下线（改为用自定义角色配置的普通账号）；新增自定义角色，
 *          其可见页面逐页勾选、权限位由页面推导。
 * 更新时间: 2026-07-30 10:00:00 CST
 * 更新内容: 菜单可见性改由账号的可见页面清单（visiblePages）决定，角色只保留写权限判定。
 */
import { CUSTOM_ROLE, pageGroup } from './pageAccess.js';

export const ROLE_LABELS = Object.freeze({
  super_admin: '超级管理员',
  admin: '管理员',
  employee: '员工',
  [CUSTOM_ROLE]: '自定义',
});

// 系统管理页（全量数据 / 账户管理）只对超管和自定义角色开放：`admin`、`employee` 即使
// dim_role 的权限位被人手改坏，也进不去系统管理。自定义角色的权限位由页面推导，不来自 dim_role。
export const SYSTEM_ADMIN_ROLES = Object.freeze(['super_admin', CUSTOM_ROLE]);

export const PERMISSIONS = Object.freeze({
  WRITE_BUSINESS_DATA: 'canWriteBusinessData',
  ACCESS_MAINTENANCE: 'canAccessMaintenance',
  MANAGE_ACCOUNTS: 'canManageAccounts',
  BULK_IMPORT: 'canBulkImport',
  CLEAR_DATA: 'canClearData',
});

const SYSTEM_PAGE_PERMISSIONS = Object.freeze({
  'admin-data': [PERMISSIONS.BULK_IMPORT, PERMISSIONS.CLEAR_DATA],
  'admin-accounts': [PERMISSIONS.MANAGE_ACCOUNTS],
});

export function hasPermission(user, permission) {
  if (!Object.hasOwn(ROLE_LABELS, user?.role)) return false;
  return user.permissions?.[permission] === true;
}

export function getRoleLabel(role) {
  return ROLE_LABELS[role] ?? '未知角色';
}

/** 该页面是否在账号的可见页面清单里（清单由账户管理逐页勾选，服务端同样校验）。 */
export function isPageVisible(user, pageKey) {
  return Array.isArray(user?.visiblePages) && user.visiblePages.includes(pageKey);
}

export function canOpenSystemPage(user, pageKey) {
  const required = SYSTEM_PAGE_PERMISSIONS[pageKey];
  if (!Array.isArray(required) || !SYSTEM_ADMIN_ROLES.includes(user?.role)) return false;
  if (!isPageVisible(user, pageKey)) return false;
  return required.some((permission) => hasPermission(user, permission));
}

export function canOpenMaintenancePage(user, pageKey) {
  if (Object.hasOwn(SYSTEM_PAGE_PERMISSIONS, pageKey)) return canOpenSystemPage(user, pageKey);
  if (!isPageVisible(user, pageKey)) return false;
  return hasPermission(user, PERMISSIONS.ACCESS_MAINTENANCE);
}

export function isSystemPage(pageKey) {
  return Object.hasOwn(SYSTEM_PAGE_PERMISSIONS, pageKey);
}

export function canUseSystemManagement(user) {
  return Object.keys(SYSTEM_PAGE_PERMISSIONS).some((pageKey) => canOpenSystemPage(user, pageKey));
}

/** 数据维护入口是否露出：至少有一个未隐藏的维护页在该账号的清单里。 */
export function canUseMaintenance(user, maintenanceItems) {
  return maintenanceItems.some((item) => !item.hidden && canOpenMaintenancePage(user, item.key));
}

export function buildDashboardMenu(menuItems, maintenanceItems, user) {
  const items = menuItems
    .filter((item) => isPageVisible(user, item.key))
    .map((item) => ({ ...item, section: '导航', icon: item.icon ?? item.key }));
  if (canUseMaintenance(user, maintenanceItems)) {
    items.push({ key: 'data-maintenance', name: '数据维护', icon: 'target', section: '系统' });
  }
  // 系统页收进"系统管理"这一个入口里，和"数据维护"一样只在主看板侧栏
  // 露出一个二级页面的入口，不单独占一个分组。
  if (canUseSystemManagement(user)) {
    items.push({ key: 'system-management', name: '系统管理', icon: 'database', section: '系统' });
  }
  return items;
}

export function buildSystemMenu(user) {
  const items = [{ key: 'dashboard-home', name: '经营总览', icon: 'return', section: '导航' }];
  if (canOpenSystemPage(user, 'admin-data')) {
    items.push({ key: 'admin-data', name: '全量数据管理', icon: 'database', section: '系统管理' });
  }
  if (canOpenSystemPage(user, 'admin-accounts')) {
    items.push({ key: 'admin-accounts', name: '账户管理', icon: 'accounts', section: '系统管理' });
  }
  return items;
}

export function buildMaintenanceMenu(menuItems, user) {
  const items = [{ key: 'dashboard-home', name: '经营总览', icon: 'return', section: '导航' }];

  // 数据维护工作台只展示业务维护分组；系统治理页面已在“系统管理”入口里独立成一套
  // 侧栏（见 buildSystemMenu），不再拼进这里，避免和数据维护挤在同一个导航栏。
  items.push(...menuItems
    .filter((item) => !item.hidden)
    .filter((item) => pageGroup(item.key) === 'maintenance')
    .filter((item) => canOpenMaintenancePage(user, item.key))
    .filter((item) => !item.requiredPermission || hasPermission(user, item.requiredPermission))
    .map((item) => ({ ...item, section: item.section ?? '数据维护' })));
  return items;
}
