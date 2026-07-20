/*
 * 更新时间: 2026-07-17 19:20:00 CST
 * 更新内容: 新增经营月份回看控件，明确历史数据不删除，算力继续使用外部接口最新同步口径。
 */
import './AnalysisMonthSwitch.css';

function formatBusinessMonth(yearMonth) {
  const match = String(yearMonth || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) return '等待经营数据';
  return `${match[1]}年${Number(match[2])}月`;
}

export default function AnalysisMonthSwitch({
  mode = 'business',
  selectedMonth = '',
  latestMonth = '',
  previousMonth = '',
  loading = false,
  error = '',
  onSelectPeriod,
}) {
  if (mode === 'compute') {
    return (
      <section className="analysis-period analysis-period--compute" aria-label="算力数据口径">
        <div className="analysis-period__heading">
          <span>算力口径</span>
          <b><i aria-hidden="true" />最新同步</b>
        </div>
        <p>外部接口数据，不随经营月份切换</p>
      </section>
    );
  }

  const isLatest = Boolean(latestMonth) && selectedMonth === latestMonth;
  const isPrevious = Boolean(previousMonth) && selectedMonth === previousMonth;
  const selectedLabel = formatBusinessMonth(selectedMonth || latestMonth);

  return (
    <section className="analysis-period" aria-label="经营分析月份" aria-busy={loading}>
      <div className="analysis-period__heading">
        <span>经营月份</span>
        <b>{loading ? '正在切换…' : selectedLabel}</b>
      </div>
      <div className="analysis-period__options" role="group" aria-label="切换经营分析月份">
        <button
          type="button"
          className={isLatest ? 'is-active' : ''}
          aria-pressed={isLatest}
          disabled={loading || !latestMonth}
          onClick={() => onSelectPeriod?.('latest')}
        >
          最新月
        </button>
        <button
          type="button"
          className={isPrevious ? 'is-active' : ''}
          aria-pressed={isPrevious}
          disabled={loading || !previousMonth}
          onClick={() => onSelectPeriod?.('previous')}
        >
          上月
        </button>
      </div>
      <p className={error ? 'analysis-period__note analysis-period__note--error' : 'analysis-period__note'} role={error ? 'alert' : undefined}>
        {error || (isPrevious ? '历史回看 · 数据未删除' : '最新业务月 · 算力保持最新同步')}
      </p>
    </section>
  );
}
