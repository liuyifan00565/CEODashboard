/*
 * 更新时间: 2026-08-03 CST
 * 更新内容: 页面清单恢复业务大类维护；沿用 channel-maintenance 技术键兼容既有账号授权。
 *
 * 这里是「驾驶舱里有哪些页面」的唯一清单，前端菜单、账户管理的页面勾选弹窗和服务端页面门禁
 * 都从这里取值。隐藏页（MAINTENANCE_MENU 里 hidden 的正式交付维护）不进清单：用户navigate
 * 不到，也就不需要授权；将来放开入口时，同步在这里补一行即可。
 */

export const PAGE_GROUPS = Object.freeze([
  { key: 'dashboard', label: '经营看板' },
  { key: 'maintenance', label: '数据维护' },
  { key: 'system', label: '系统管理' },
]);

export const PAGES = Object.freeze([
  { key: 'overview', name: '经营总览', group: 'dashboard' },
  { key: 'compute', name: '积分用量', group: 'dashboard' },
  { key: 'delivery', name: '试用转化', group: 'dashboard' },
  { key: 'crm-pipeline', name: '销售管道', group: 'dashboard' },
  { key: 'current-customers', name: '客户概览', group: 'dashboard' },
  { key: 'update-monitor-maintenance', name: '数据更新看板', group: 'maintenance' },
  { key: 'org-maintenance', name: '组织与人员', group: 'maintenance' },
  { key: 'channel-maintenance', name: '业务大类维护', group: 'maintenance' },
  { key: 'target-maintenance', name: '目标与预期', group: 'maintenance' },
  { key: 'cost-maintenance', name: '成本维护', group: 'maintenance' },
  { key: 'presale-trial-maintenance', name: '试用数据导入', group: 'maintenance' },
  { key: 'admin-data', name: '数据管理', group: 'system' },
  { key: 'admin-accounts', name: '账户管理', group: 'system' },
]);

const PAGE_BY_KEY = new Map(PAGES.map((page) => [page.key, page]));

export function pageGroup(pageKey) {
  return PAGE_BY_KEY.get(pageKey)?.group ?? null;
}

export function pageName(pageKey) {
  return PAGE_BY_KEY.get(pageKey)?.name ?? pageKey;
}

export function pageKeysInGroup(groupKey) {
  return PAGES.filter((page) => page.group === groupKey).map((page) => page.key);
}

const ALL_PAGE_KEYS = PAGES.map((page) => page.key);

// 自定义角色：不套预设，逐页勾选，权限位由勾选结果推导（见 derivePermissions）。
export const CUSTOM_ROLE = 'custom';

// 固定角色 → 可见页面预设。选中固定角色即把账号的页面恢复成对应预设；
// 想偏离预设就改成自定义角色，两者不会出现「角色是管理员但页面另一套」的中间态。
export const ROLE_PAGE_PRESETS = Object.freeze({
  super_admin: Object.freeze([...ALL_PAGE_KEYS]),
  admin: Object.freeze([
    ...pageKeysInGroup('dashboard'),
    ...pageKeysInGroup('maintenance'),
  ]),
  employee: Object.freeze([...pageKeysInGroup('dashboard')]),
});

export function isFixedRole(role) {
  return Object.hasOwn(ROLE_PAGE_PRESETS, role);
}

/**
 * 自定义角色的权限位由可见页面推导：勾一个页面就给它跑起来所需的权限，
 * 不再出现「勾了账户管理却没有管账号权限」这种点了没反应的组合。
 */
export function derivePermissions(pageKeys) {
  const pages = new Set(normalizePageKeys(pageKeys));
  const hasMaintenancePage = pageKeysInGroup('maintenance').some((key) => pages.has(key));
  return {
    canWriteBusinessData: hasMaintenancePage,
    canAccessMaintenance: hasMaintenancePage,
    canManageAccounts: pages.has('admin-accounts'),
    canBulkImport: pages.has('admin-data'),
    canClearData: pages.has('admin-data'),
  };
}

/** 固定角色用 dim_role 的权限位，自定义角色用页面推导出来的权限位。 */
export function resolvePermissions(role, roleFlags, pageKeys) {
  if (role === CUSTOM_ROLE) return derivePermissions(pageKeys);
  return roleFlags;
}

/** 去掉未知键与重复项，并按 PAGES 的顺序稳定排序，便于与预设逐项比对。 */
export function normalizePageKeys(pageKeys) {
  if (!Array.isArray(pageKeys)) return [];
  const selected = new Set(pageKeys.map((key) => String(key)));
  return ALL_PAGE_KEYS.filter((key) => selected.has(key));
}

/** dim_user.visible_pages（逗号分隔文本）→ 页面键数组；NULL/undefined 表示未单独配置。 */
export function parseVisiblePages(column) {
  if (column == null) return null;
  return normalizePageKeys(String(column).split(','));
}

/** 页面键数组 → dim_user.visible_pages 存储值；null 表示改回跟随角色预设。 */
export function serializeVisiblePages(pageKeys) {
  if (pageKeys == null) return null;
  return normalizePageKeys(pageKeys).join(',');
}

/** 账号实际可见的页面：未单独配置（null/undefined）时回落到角色预设。 */
export function resolveVisiblePages(role, pageKeys) {
  if (pageKeys == null) return [...(ROLE_PAGE_PRESETS[role] ?? [])];
  return normalizePageKeys(pageKeys);
}
