/*
 * 更新时间: 2026-07-30 10:00:00 CST
 * 更新内容: 新增账号可见页面勾选弹窗，支持按「经营看板 / 数据维护 / 系统管理」整组全选。
 */
import { PAGES, PAGE_GROUPS, pageBlockedReason } from '../lib/pageAccess';
import AccessibleDialog from './AccessibleDialog';

export default function PageAccessDialog({
  open,
  accountLabel,
  selected,
  roleCapability,
  onChange,
  onClose,
}) {
  const selectedSet = new Set(selected);

  function toggle(pageKey, checked) {
    const next = PAGES
      .map((page) => page.key)
      .filter((key) => (key === pageKey ? checked : selectedSet.has(key)));
    onChange(next);
  }

  function toggleGroup(groupKey, checked) {
    const groupKeys = PAGES
      .filter((page) => page.group === groupKey && !pageBlockedReason(page.group, roleCapability))
      .map((page) => page.key);
    const next = PAGES
      .map((page) => page.key)
      .filter((key) => (groupKeys.includes(key) ? checked : selectedSet.has(key)));
    onChange(next);
  }

  return (
    <AccessibleDialog
      open={open}
      title="可见页面"
      description={`勾选 ${accountLabel || '该账号'} 登录后能进入的页面；未勾选的页面不会出现在侧栏，接口也会拒绝访问。`}
      onClose={onClose}
    >
      <div className="adm-page-access">
        {PAGE_GROUPS.map((group) => {
          const groupPages = PAGES.filter((page) => page.group === group.key);
          const selectablePages = groupPages.filter((page) => !pageBlockedReason(page.group, roleCapability));
          const allSelected = selectablePages.length > 0
            && selectablePages.every((page) => selectedSet.has(page.key));
          return (
            <section className="adm-page-access__group" key={group.key}>
              <header className="adm-page-access__group-head">
                <strong>{group.label}</strong>
                <button
                  className="adm-btn adm-btn--small"
                  type="button"
                  onClick={() => toggleGroup(group.key, !allSelected)}
                  disabled={selectablePages.length === 0}
                >
                  {allSelected ? '全不选' : '全选'}
                </button>
              </header>
              <div className="adm-page-access__grid">
                {groupPages.map((page) => {
                  const blocked = pageBlockedReason(page.group, roleCapability);
                  return (
                    <label className="adm-check" key={page.key} title={blocked}>
                      <input
                        type="checkbox"
                        checked={selectedSet.has(page.key)}
                        disabled={Boolean(blocked)}
                        onChange={(event) => toggle(page.key, event.target.checked)}
                      />
                      {page.name}
                    </label>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      <footer className="adm-dialog__actions">
        <button className="adm-btn adm-btn--primary" type="button" onClick={onClose} data-autofocus>完成</button>
      </footer>
    </AccessibleDialog>
  );
}
