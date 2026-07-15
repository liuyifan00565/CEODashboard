export const COLOR = {
  up: '#B89CFF',
  down: '#F06A8B',
  good: '#8E86FF',
  warn: '#F06A8B',
  gold: '#C9A96B',
  txt: '#F7F8FC',
  muted: '#B9C2D4',
  line: 'rgba(218,226,255,.10)',
  axis: 'rgba(218,226,255,.34)',
  // 进度条统一语义：80% 以下风险玫红，80-99% 银紫玫瑰，100% 及以上香槟目标色。
  goodGradient: 'linear-gradient(90deg,#8E86FF 0%,#B89CFF 46%,#E4B8D7 100%)',
  warnGradient: 'linear-gradient(90deg,#B84E68 0%,#F06A8B 58%,#FF9EB4 100%)',
  goldGradient: 'linear-gradient(90deg,#8E7040 0%,#C9A96B 58%,#E3D2A4 100%)',
};

export const isRiskCompletion = (pct) => (Number(pct) || 0) < 80;

// 环比涨跌颜色：上涨用品牌月光紫，下降统一进入风险色。
export const deltaColor = (v) => (v >= 0 ? COLOR.up : COLOR.warn);
export const deltaArrow = (v) => (v >= 0 ? '↑' : '↓');
export const fmtDelta = (v) => `${deltaArrow(v)}${Math.abs(Number(v) || 0)}%`;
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
// progressGradient 返回 CSS background 可直接使用的渐变字符串，仅供进度条 fill 元素使用。
export const progressGradient = (pct, midColor = COLOR.txt) => {
  void midColor;
  const value = Number(pct) || 0;
  if (value >= 100) return COLOR.goldGradient;
  if (value >= 80) return COLOR.goodGradient;
  return COLOR.warnGradient;
};

export const fmtWan = (v) => `${Number(v).toLocaleString('zh-CN')} 万`;
export const fmtMoney = (v) => `¥${Number(v).toLocaleString('zh-CN')}`;
export const fmtPct = (v) => `${v}%`;
