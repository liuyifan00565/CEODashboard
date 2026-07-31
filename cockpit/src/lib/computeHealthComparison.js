// 更新时间: 2026-07-31 CST
// 更新内容: 统一健康分上月同期的差值、文案与语义色，供页面和单测共用。

export function formatComputeHealthComparison(currentScore, baselineScore) {
  const current = Number(currentScore);
  const baseline = Number(baselineScore);
  if (!Number.isFinite(current) || !Number.isFinite(baseline)) return null;

  const delta = current - baseline;
  return {
    delta,
    tone: delta > 0 ? 'is-up' : delta < 0 ? 'is-down' : 'is-flat',
    value: delta > 0 ? `+${delta} 分` : delta < 0 ? `${delta} 分` : '持平',
  };
}
