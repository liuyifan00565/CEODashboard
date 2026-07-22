export const ROLE_LABELS = Object.freeze({
  super_admin: '超级管理员',
  admin: '管理员',
  ceo: 'CEO',
  employee: '员工',
});

// CEO 是超级管理员的经营视角变体：系统管理与超管一致，仅以下数据维护页对其隐藏。
export const SYSTEM_ADMIN_ROLES = Object.freeze(['super_admin', 'ceo']);

export const CEO_RESTRICTED_MAINTENANCE_PAGES = Object.freeze([
  'org-maintenance',
  'channel-maintenance',
  'customer-workbook-maintenance',
  'presale-trial-maintenance',
]);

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
  if (!Array.isArray(required) || !SYSTEM_ADMIN_ROLES.includes(user?.role)) return false;
  if (pageKey === 'daily-data-correction') {
    return required.every((permission) => hasPermission(user, permission));
  }
  return required.some((permission) => hasPermission(user, permission));
}

export function canOpenMaintenancePage(user, pageKey) {
  if (Object.hasOwn(SYSTEM_PAGE_PERMISSIONS, pageKey)) return canOpenSystemPage(user, pageKey);
  if (user?.role === 'ceo' && CEO_RESTRICTED_MAINTENANCE_PAGES.includes(pageKey)) return false;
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

  // 数据维护工作台只展示业务维护分组；系统治理页面已在“系统管理”入口里独立成一套
  // 侧栏（见 buildSystemMenu），不再拼进这里，避免和数据维护挤在同一个导航栏。
  if (hasPermission(user, PERMISSIONS.ACCESS_MAINTENANCE)) {
    items.push(...menuItems
      .filter((item) => !item.hidden)
      .filter((item) => !(user?.role === 'ceo' && CEO_RESTRICTED_MAINTENANCE_PAGES.includes(item.key)))
      .filter((item) => !item.requiredPermission || hasPermission(user, item.requiredPermission))
      .map((item) => ({ ...item, section: item.section ?? '数据维护' })));
  }
  return items;
}
