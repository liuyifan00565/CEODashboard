export const COLOR = {
  up: '#3BAE6E',
  down: '#D6536E',
  good: '#3BAE6E',
  warn: '#D6536E',
  gold: '#E0A45C',
  txt: '#F8FAFC',
  muted: '#B7C0CC',
  line: 'rgba(218,226,255,.10)',
  axis: 'rgba(218,226,255,.34)',
  // 进度条统一语义：80% 以下风险玫红，80-99% 品牌紫平涂，100% 及以上香槟金目标色。
  goodFill: '#7C4DEF',
  warnFill: '#D6536E',
  goldFill: '#C9822E',
};

export const isRiskCompletion = (pct) => (Number(pct) || 0) < 80;

// 环比涨跌颜色：上涨用绿色，下降统一进入风险色。
export const deltaColor = (v) => (v >= 0 ? COLOR.up : COLOR.warn);
export const deltaArrow = (v) => (v >= 0 ? '↑' : '↓');
export const fmtDelta = (v) => `${deltaArrow(v)}${Math.abs(Number(v) || 0)}%`;
export const fmtNullableDelta = (value) => (
  value == null || !Number.isFinite(Number(value)) ? '—' : fmtDelta(value)
);
export const riskAdjustedDelta = ({ progress, gap, delta } = {}) => {
  if (delta == null) return null;
  void progress;
  const value = Number(delta) || 0;
  return Number(gap) > 0 ? -Math.abs(value) : value;
};

// progressColor 返回纯色，供 ECharts label.color 和文字 color 使用。
export const progressColor = (pct, midColor = COLOR.good, goldColor = COLOR.gold, warnColor = COLOR.warn) => {
  const value = Number(pct) || 0;
  if (value >= 100) return goldColor || COLOR.gold;
  if (value >= 80) return midColor || COLOR.good;
  return warnColor || COLOR.warn;
};
// progressFill 返回 CSS background 可直接使用的平涂色，仅供进度条 fill 元素使用。
export const progressFill = (pct, midColor = COLOR.txt) => {
  void midColor;
  const value = Number(pct) || 0;
  if (value >= 100) return COLOR.goldFill;
  if (value >= 80) return COLOR.goodFill;
  return COLOR.warnFill;
};

export const fmtWan = (v) => `${Number(v).toLocaleString('zh-CN')} 万`;
export const fmtMoney = (v) => `¥${Number(v).toLocaleString('zh-CN')}`;
export const fmtPct = (v) => `${v}%`;
