/*
 * 更新时间: 2026-07-30 10:00:00 CST
 * 更新内容: 新增按账号配置可见页面的清单与角色预设，替代原来的账号「关联人员」字段。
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
  { key: 'compute', name: '积分用量分析', group: 'dashboard' },
  { key: 'delivery', name: '售前与试用', group: 'dashboard' },
  { key: 'current-customers', name: '当前客户', group: 'dashboard' },
  { key: 'update-monitor-maintenance', name: '数据更新看板', group: 'maintenance' },
  { key: 'org-maintenance', name: '组织与人员', group: 'maintenance' },
  { key: 'channel-maintenance', name: '渠道维护', group: 'maintenance' },
  { key: 'target-maintenance', name: '目标与预期', group: 'maintenance' },
  { key: 'cost-maintenance', name: '成本维护', group: 'maintenance' },
  { key: 'presale-trial-maintenance', name: '试用数据导入', group: 'maintenance' },
  { key: 'admin-data', name: '全量数据管理', group: 'system' },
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

// 角色 → 默认可见页面。账号未单独配置页面时按这里展开；配置后与预设不一致的账号在
// 账户管理里显示为「自定义」。CEO 是超管的经营视角变体：主数据与业务导入页对其隐藏。
export const ROLE_PAGE_PRESETS = Object.freeze({
  super_admin: Object.freeze([...ALL_PAGE_KEYS]),
  ceo: Object.freeze([
    'overview', 'compute', 'delivery', 'current-customers',
    'update-monitor-maintenance', 'target-maintenance', 'cost-maintenance',
    'admin-data', 'admin-accounts',
  ]),
  admin: Object.freeze([
    ...pageKeysInGroup('dashboard'),
    ...pageKeysInGroup('maintenance'),
  ]),
  employee: Object.freeze([...pageKeysInGroup('dashboard')]),
});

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

/** 该角色的权限位是否撑得起这个分组的页面；撑不起来的页面在勾选弹窗里禁选并说明原因。 */
export function pageBlockedReason(groupKey, roleCapability) {
  if (groupKey === 'maintenance' && !roleCapability?.canAccessMaintenance) {
    return '该角色没有数据维护权限';
  }
  if (groupKey === 'system' && !roleCapability?.isSystemAdmin) {
    return '系统管理页仅限超级管理员或 CEO';
  }
  return '';
}

export function isRolePreset(role, pageKeys) {
  const preset = ROLE_PAGE_PRESETS[role];
  if (!preset) return false;
  const normalized = normalizePageKeys(pageKeys);
  return normalized.length === preset.length && normalized.every((key, index) => key === preset[index]);
}
