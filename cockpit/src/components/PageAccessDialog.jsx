/*
 * 更新时间: 2026-07-30 14:00:00 CST
 * 更新内容: 去掉按角色禁选的逻辑（自定义角色的权限位由页面推导），改为实时展示勾选结果换来的权限。
 * 更新时间: 2026-07-30 10:00:00 CST
 * 更新内容: 新增账号可见页面勾选弹窗，支持按「经营看板 / 数据维护 / 系统管理」整组全选。
 */
import { derivePermissions, isFixedRole, PAGES, PAGE_GROUPS } from '../lib/pageAccess';
import { getRoleLabel } from '../lib/permissions';
import AccessibleDialog from './AccessibleDialog';

const PERMISSION_LABELS = [
  ['canAccessMaintenance', '进入数据维护'],
  ['canWriteBusinessData', '写入业务数据'],
  ['canBulkImport', '完整工作簿导入'],
  ['canClearData', '清除 / 清空数据'],
  ['canManageAccounts', '管理账号'],
];

export default function PageAccessDialog({
  open,
  accountLabel,
  role,
  selected,
  onChange,
  onClose,
}) {
  const selectedSet = new Set(selected);
  const granted = derivePermissions(selected);
  const grantedLabels = PERMISSION_LABELS.filter(([key]) => granted[key]).map(([, label]) => label);

  function toggle(pageKey, checked) {
    onChange(PAGES
      .map((page) => page.key)
      .filter((key) => (key === pageKey ? checked : selectedSet.has(key))));
  }

  function toggleGroup(groupKey, checked) {
    const groupKeys = PAGES.filter((page) => page.group === groupKey).map((page) => page.key);
    onChange(PAGES
      .map((page) => page.key)
      .filter((key) => (groupKeys.includes(key) ? checked : selectedSet.has(key))));
  }

  return (
    <AccessibleDialog
      open={open}
      title="可见页面"
      description={`勾选 ${accountLabel || '该账号'} 登录后能进入的页面；未勾选的页面不会出现在侧栏，接口也会拒绝访问。`}
      onClose={onClose}
    >
      <div className="adm-page-access">
        {isFixedRole(role) && (
          <p className="adm-inline-note" role="note">
            当前是「{getRoleLabel(role)}」的预设页面，改动任意一项会把该账号的权限改为「自定义」。
          </p>
        )}
        {PAGE_GROUPS.map((group) => {
          const groupPages = PAGES.filter((page) => page.group === group.key);
          const allSelected = groupPages.every((page) => selectedSet.has(page.key));
          return (
            <section className="adm-page-access__group" key={group.key}>
              <header className="adm-page-access__group-head">
                <strong>{group.label}</strong>
                <button
                  className="adm-btn adm-btn--small"
                  type="button"
                  onClick={() => toggleGroup(group.key, !allSelected)}
                >
                  {allSelected ? '全不选' : '全选'}
                </button>
              </header>
              <div className="adm-page-access__grid">
                {groupPages.map((page) => (
                  <label className="adm-check" key={page.key}>
                    <input
                      type="checkbox"
                      checked={selectedSet.has(page.key)}
                      onChange={(event) => toggle(page.key, event.target.checked)}
                    />
                    {page.name}
                  </label>
                ))}
              </div>
            </section>
          );
        })}
        <p className="adm-page-access__granted" role="status">
          <strong>自定义角色由此得到的权限</strong>
          <span>{grantedLabels.length ? grantedLabels.join(' · ') : '仅查看所勾选的看板页面'}</span>
        </p>
      </div>
      <footer className="adm-dialog__actions">
        <button className="adm-btn adm-btn--primary" type="button" onClick={onClose} data-autofocus>完成</button>
      </footer>
    </AccessibleDialog>
  );
}
