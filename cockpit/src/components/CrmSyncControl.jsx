import AccessibleDialog from './AccessibleDialog.jsx';
import { useCrmSync } from '../hooks/useCrmSync.js';
import './AdminSystem.css';
import './CrmSyncControl.css';

const DEFAULT_OBJECT_COUNT = 23;

function formatCompletionTime(value) {
  if (!value) return '时间未知';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '时间未知';
  return date.toLocaleString('zh-CN', { hour12: false });
}

export default function CrmSyncControl({ user, completedRunIds, onCompleted }) {
  const isSuperAdmin = user?.role === 'super_admin';
  const {
    confirmationOpen,
    starting,
    error,
    sync,
    openConfirmation,
    closeConfirmation,
    confirmStart,
  } = useCrmSync({
    enabled: isSuperAdmin,
    completedRunIds,
    onComplete: (completedSync) => {
      if (completedSync?.status === 'success' || completedSync?.status === 'partial') {
        onCompleted?.(completedSync);
      }
    },
  });

  if (!isSuperAdmin) return null;

  const status = sync?.status ?? 'idle';
  const running = status === 'running';
  const completedObjectCount = Number(sync?.completedObjectCount) || 0;
  const totalObjectCount = Number(sync?.totalObjectCount) || DEFAULT_OBJECT_COUNT;
  const failedObjectCount = Number(sync?.failedObjectCount) || 0;
  const recordCount = Number(sync?.recordCount) || 0;
  const retrying = status === 'failed' || status === 'interrupted';

  return (
    <section className={`mnt-crm-sync mnt-crm-sync--${status}`} aria-label="CRM 数据同步">
      <div className="mnt-crm-sync__header">
        <div>
          <strong>CRM 数据同步</strong>
          <p>同步 CRM 经营数据，并刷新 2026 年 8 月起的回款与目标。</p>
        </div>
        <button
          className="mnt-btn mnt-btn--primary mnt-crm-sync__button"
          type="button"
          onClick={openConfirmation}
          disabled={starting || running}
        >
          {running ? 'CRM 同步进行中' : retrying ? '重试 CRM 同步' : '从 CRM 同步'}
        </button>
      </div>

      <div
        className="mnt-crm-sync__status"
        role="status"
        aria-live="polite"
        aria-busy={starting || running}
      >
        {starting && <p>正在提交同步任务…</p>}
        {!starting && status === 'idle' && (
          <p>CRM 是 2026 年 8 月起的经营回款与目标权威来源。</p>
        )}
        {!starting && running && (
          <>
            <div className="mnt-crm-sync__progress-head">
              <strong>已完成 {completedObjectCount} / {totalObjectCount}</strong>
              <span>{Math.round((completedObjectCount / totalObjectCount) * 100)}%</span>
            </div>
            <progress
              className="mnt-crm-sync__progress"
              value={completedObjectCount}
              max={totalObjectCount}
              aria-label={`CRM 同步进度：已完成 ${completedObjectCount} / ${totalObjectCount}`}
            />
            <dl className="mnt-crm-sync__facts">
              <div><dt>当前对象</dt><dd>{sync?.currentObject || '准备中'}</dd></div>
              <div><dt>记录</dt><dd>{recordCount.toLocaleString('zh-CN')}</dd></div>
              <div><dt>失败对象</dt><dd>{failedObjectCount}</dd></div>
            </dl>
          </>
        )}
        {!starting && status === 'success' && (
          <div className="mnt-crm-sync__outcome mnt-crm-sync__outcome--success">
            <strong>同步完成</strong>
            <span>完成于 {formatCompletionTime(sync?.finishedAt)}，共同步 {recordCount.toLocaleString('zh-CN')} 条记录。</span>
          </div>
        )}
        {!starting && status === 'partial' && (
          <div className="mnt-crm-sync__outcome mnt-crm-sync__outcome--warning">
            <strong>部分同步完成</strong>
            <span>
              {failedObjectCount > 0
                ? `${failedObjectCount} 个对象失败，共同步 ${recordCount.toLocaleString('zh-CN')} 条记录。`
                : `共同步 ${recordCount.toLocaleString('zh-CN')} 条记录，但经营数据尚未完全就绪。`}
            </span>
            <span className="mnt-crm-sync__error-summary">{sync?.errorMessage || '部分对象同步失败，请稍后重试。'}</span>
          </div>
        )}
        {!starting && status === 'failed' && (
          <div className="mnt-crm-sync__outcome mnt-crm-sync__outcome--error">
            <strong>同步失败</strong>
            <span>{sync?.errorMessage || '同步未完成，请重试。'}</span>
          </div>
        )}
        {!starting && status === 'interrupted' && (
          <div className="mnt-crm-sync__outcome mnt-crm-sync__outcome--error">
            <strong>同步已中断</strong>
            <span>{sync?.errorMessage || '上一次同步意外中断，请重新发起。'}</span>
          </div>
        )}
        {error && <p className="mnt-crm-sync__request-error">{error.message || 'CRM 同步请求失败。'}</p>}
      </div>

      <AccessibleDialog
        open={confirmationOpen}
        title="确认同步 CRM 经营数据"
        description="将同步 23 类已授权对象，并刷新 2026 年 8 月起的经营回款与目标。"
        onClose={closeConfirmation}
        closeLabel="取消 CRM 同步"
        lockClose={starting}
        className="adm-dialog__panel--narrow mnt-crm-sync__dialog"
      >
        <div className="mnt-crm-sync__dialog-body">
          <p>同步由后台继续执行，运行期间无法重复发起。</p>
          {error && <p className="mnt-crm-sync__request-error">{error.message || 'CRM 同步请求失败。'}</p>}
        </div>
        <footer className="adm-dialog__actions mnt-crm-sync__dialog-actions">
          <button className="mnt-btn" type="button" onClick={closeConfirmation} disabled={starting}>取消</button>
          <button
            className="mnt-btn mnt-btn--primary"
            type="button"
            onClick={confirmStart}
            disabled={starting}
            data-autofocus
          >
            {starting ? '正在启动…' : '确认同步'}
          </button>
        </footer>
      </AccessibleDialog>
    </section>
  );
}
