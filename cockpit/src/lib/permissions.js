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
  if (pageKey === 'daily-data-correction') {
    return hasPermission(user, PERMISSIONS.ACCESS_MAINTENANCE)
      && hasPermission(user, PERMISSIONS.WRITE_BUSINESS_DATA);
  }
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
  // 全量数据管理/账户管理是超管专属系统页，收进"系统管理"这一个入口里，
  // 和"数据维护"一样只在主看板侧栏露出一个二级页面的入口，不单独占一个分组。
  if (canUseSystemManagement(user)) {
    items.push({ key: 'system-management', name: '系统管理', icon: 'database', section: '系统' });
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

  // 全量数据管理/账户管理已经在主看板侧栏的"系统管理"入口里单独露出（见 buildSystemMenu），
  // 数据维护侧栏不再重复展示，避免同一个页面在两个地方都能进。
  if (hasPermission(user, PERMISSIONS.ACCESS_MAINTENANCE)) {
    items.push(...menuItems
      .filter((item) => !item.requiredPermission || hasPermission(user, item.requiredPermission))
      .map((item) => ({ ...item, section: '数据维护' })));
  }
  return items;
}
