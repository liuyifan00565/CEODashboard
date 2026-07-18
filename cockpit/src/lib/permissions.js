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
  return Array.isArray(required) && required.some((permission) => hasPermission(user, permission));
}

export function canOpenMaintenancePage(user, pageKey) {
  if (Object.hasOwn(SYSTEM_PAGE_PERMISSIONS, pageKey)) return canOpenSystemPage(user, pageKey);
  return hasPermission(user, PERMISSIONS.ACCESS_MAINTENANCE);
}

export function isSystemPage(pageKey) {
  return Object.hasOwn(SYSTEM_PAGE_PERMISSIONS, pageKey);
}

export function buildDashboardMenu(menuItems, user) {
  const items = menuItems.map((item) => ({ ...item, section: '导航', icon: item.icon ?? item.key }));
  if (hasPermission(user, PERMISSIONS.ACCESS_MAINTENANCE)) {
    items.push({ key: 'data-maintenance', name: '数据维护', icon: 'target', section: '系统' });
  }
  // 全量数据管理/账户管理是超管专属系统页，之前只在进入"数据维护"之后才出现在二级侧栏里，
  // 主看板侧栏完全看不到；现在有权限就直接露出，点击直达对应页面，不必先绕进数据维护。
  if (hasPermission(user, PERMISSIONS.BULK_IMPORT) || hasPermission(user, PERMISSIONS.CLEAR_DATA)) {
    items.push({ key: 'admin-data', name: '全量数据管理', icon: 'database', section: '系统管理' });
  }
  if (hasPermission(user, PERMISSIONS.MANAGE_ACCOUNTS)) {
    items.push({ key: 'admin-accounts', name: '账户管理', icon: 'accounts', section: '系统管理' });
  }
  return items;
}

export function buildSystemMenu(user) {
  const items = [{ key: 'dashboard-home', name: '经营总览', icon: 'return', section: '导航' }];
  if (hasPermission(user, PERMISSIONS.BULK_IMPORT) || hasPermission(user, PERMISSIONS.CLEAR_DATA)) {
    items.push({ key: 'admin-data', name: '全量数据管理', icon: 'database', section: '系统管理' });
  }
  if (hasPermission(user, PERMISSIONS.MANAGE_ACCOUNTS)) {
    items.push({ key: 'admin-accounts', name: '账户管理', icon: 'accounts', section: '系统管理' });
  }
  return items;
}

export function buildMaintenanceMenu(menuItems, user) {
  const items = [{ key: 'dashboard-home', name: '经营总览', icon: 'return', section: '导航' }];

  if (hasPermission(user, PERMISSIONS.ACCESS_MAINTENANCE)) {
    items.push(...menuItems.map((item) => ({ ...item, section: '数据维护' })));
  }
  if (hasPermission(user, PERMISSIONS.BULK_IMPORT) || hasPermission(user, PERMISSIONS.CLEAR_DATA)) {
    items.push({ key: 'admin-data', name: '全量数据管理', icon: 'database', section: '系统管理' });
  }
  if (hasPermission(user, PERMISSIONS.MANAGE_ACCOUNTS)) {
    items.push({ key: 'admin-accounts', name: '账户管理', icon: 'accounts', section: '系统管理' });
  }
  return items;
}
