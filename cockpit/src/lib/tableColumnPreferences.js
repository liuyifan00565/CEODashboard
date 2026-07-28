// 更新时间: 2026-07-28 CST
// 更新内容: 新增可跨会话保存的表格列显隐偏好读写逻辑。

/**
 * 偏好存成 { [列 key]: boolean } 的显式选择，而不是「可见列名单」。
 * 这样以后新增列时，旧的存档里没有该 key，就会落回该列自己的默认值，
 * 而不是因为不在名单里被永久隐藏。
 */
export function parseColumnPreferences(raw) {
  if (typeof raw !== 'string' || !raw) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};

  const preferences = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === 'boolean') preferences[key] = value;
  }
  return preferences;
}

export function isColumnVisible(column, preferences = {}) {
  // 锁定列（例如作为行标识的负责人）永远显示，旧存档里存过 false 也一样忽略。
  if (column.locked) return true;
  const stored = preferences[column.key];
  return typeof stored === 'boolean' ? stored : column.defaultVisible !== false;
}

export function visibleColumns(columns, preferences = {}) {
  return columns.filter((column) => isColumnVisible(column, preferences));
}

/**
 * 切换一列的显隐。全部隐藏会让表格变成一片空白且无法再点回来，
 * 因此最后一列不允许被关掉，直接返回原偏好。
 */
export function toggleColumnPreference(columns, preferences = {}, key) {
  const column = columns.find((item) => item.key === key);
  if (!column || column.locked) return preferences;

  const next = { ...preferences, [key]: !isColumnVisible(column, preferences) };
  if (!visibleColumns(columns, next).length) return preferences;
  return next;
}

export function readColumnPreferences(storage, storageKey) {
  try {
    return parseColumnPreferences(storage?.getItem(storageKey));
  } catch {
    return {};
  }
}

export function writeColumnPreferences(storage, storageKey, preferences) {
  try {
    storage?.setItem(storageKey, JSON.stringify(preferences));
    return true;
  } catch {
    // 隐私模式或存储配额用尽时不应让页面崩掉，本次会话内的选择仍然有效。
    return false;
  }
}
