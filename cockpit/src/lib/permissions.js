export const ROLE_LABELS = Object.freeze({
  super_admin: '超级管理员',
  admin: '管理员',
  employee: '员工',
});

export const PERMISSIONS = Object.freeze({
  WRITE_BUSINESS_DATA: 'canWriteBusinessData',
  ACCESS_MAINTENANCE: 'canAccessMaintenance',
  MANAGE_ACCOUNTS: 'canManageAccounts',
  BULK_IMPORT: 'canBulkImport',
  CLEAR_DATA: 'canClearData',
});

const SYSTEM_PAGE_PERMISSIONS = Object.freeze({
  'admin-data': [PERMISSIONS.BULK_IMPORT, PERMISSIONS.CLEAR_DATA],
  'daily-data-correction': [PERMISSIONS.ACCESS_MAINTENANCE, PERMISSIONS.WRITE_BUSINESS_DATA],
  'admin-accounts': [PERMISSIONS.MANAGE_ACCOUNTS],
});

export function hasPermission(user, permission) {
  if (!Object.hasOwn(ROLE_LABELS, user?.role)) return false;
  return user.permissions?.[permission] === true;
}

export function getRoleLabel(role) {
  return ROLE_LABELS[role] ?? '未知角色';
}

export function canOpenSystemPage(user, pageKey) {
  const required = SYSTEM_PAGE_PERMISSIONS[pageKey];
  if (!Array.isArray(required) || user?.role !== 'super_admin') return false;
  if (pageKey === 'daily-data-correction') {
    return required.every((permission) => hasPermission(user, permission));
  }
  return required.some((permission) => hasPermission(user, permission));
}

export function canOpenMaintenancePage(user, pageKey) {
  if (Object.hasOwn(SYSTEM_PAGE_PERMISSIONS, pageKey)) return canOpenSystemPage(user, pageKey);
  return hasPermission(user, PERMISSIONS.ACCESS_MAINTENANCE);
}

export function isSystemPage(pageKey) {
  return Object.hasOwn(SYSTEM_PAGE_PERMISSIONS, pageKey);
}

export function canUseSystemManagement(user) {
  return Object.keys(SYSTEM_PAGE_PERMISSIONS).some((pageKey) => canOpenSystemPage(user, pageKey));
}

export function buildDashboardMenu(menuItems, user) {
  const items = menuItems.map((item) => ({ ...item, section: '导航', icon: item.icon ?? item.key }));
  if (hasPermission(user, PERMISSIONS.ACCESS_MAINTENANCE)) {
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
  if (canOpenSystemPage(user, 'daily-data-correction')) {
    items.push({ key: 'daily-data-correction', name: '日数据修正', icon: 'calendar', section: '系统管理' });
  }
  if (canOpenSystemPage(user, 'admin-accounts')) {
    items.push({ key: 'admin-accounts', name: '账户管理', icon: 'accounts', section: '系统管理' });
  }
  return items;
}

export function buildMaintenanceMenu(menuItems, user) {
  const items = [{ key: 'dashboard-home', name: '经营总览', icon: 'return', section: '导航' }];

  if (hasPermission(user, PERMISSIONS.ACCESS_MAINTENANCE)) {
    items.push(...menuItems
      .filter((item) => !item.requiredPermission || hasPermission(user, item.requiredPermission))
      .map((item) => ({ ...item, section: item.section ?? '数据维护' })));
  }

  // 进入任一维护工作台后都使用同一套信息架构，系统页按权限收进“系统治理”。
  if (canOpenSystemPage(user, 'admin-data')) {
    items.push({ key: 'admin-data', name: '全量数据管理', icon: 'database', section: '系统治理' });
  }
  if (canOpenSystemPage(user, 'daily-data-correction')) {
    items.push({ key: 'daily-data-correction', name: '日数据修正', icon: 'calendar', section: '系统治理' });
  }
  if (canOpenSystemPage(user, 'admin-accounts')) {
    items.push({ key: 'admin-accounts', name: '账户管理', icon: 'accounts', section: '系统治理' });
  }
  return items;
}
