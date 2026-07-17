import { useEffect, useState } from 'react';

const FALLBACK_TOKENS = {
  theme: 'dark',
  text: '#F7F8FC',
  muted: '#B9C2D4',
  faint: 'rgba(185,194,212,.62)',
  chartText: '#F7F8FC',
  chartMuted: '#B9C2D4',
  chartGrid: 'rgba(226,234,255,.070)',
  chartAxis: 'rgba(226,234,255,.28)',
  chartBar: '#8A63F5',
  chartBarCurrent: '#8A63F5',
  chartBarMuted: 'rgba(138,99,245,.26)',
  chartBarFaint: 'rgba(148,163,184,.18)',
  chartBarFaintCurrent: 'rgba(138,99,245,.16)',
  chartTooltipBg: 'rgba(9,14,28,.88)',
  chartTooltipBorder: 'rgba(255,255,255,.12)',
  chartPointer: 'rgba(155,123,255,.07)',
  chartPointBorder: '#060914',
  progressMid: '#9B7BFF',
  progressGold: '#E0A45C',
  accentStart: '#7C4DEF',
  accentMid: '#9B7BFF',
  accentEnd: '#C93FA5',
  accentLine: '#C9BAFF',
  accentGradientX: '#9B7BFF',
  accentGradientY: '#9B7BFF',
  semanticRisk: '#F06A8B',
  semanticGoal: '#E0A45C',
  semanticCapacity: '#47BFFF',
  semanticSuccessMuted: '#82BD9E',
  chartCyan: '#2E9BDE',
  chartActualBarTop: '#8A63F5',
  chartActualBarBottom: '#8A63F5',
  chartTargetBar: 'rgba(255,255,255,0.13)',
  chartRateLine: '#C9BAFF',
  chartRiskPoint: '#F06A8B',
  chartGoalLine: '#E0A45C',
};

function cssVar(styles, name, fallback) {
  return styles.getPropertyValue(name).trim() || fallback;
}

export function readThemeTokens() {
  if (typeof document === 'undefined') return FALLBACK_TOKENS;

  const root = document.documentElement;
  const styles = getComputedStyle(root);

  return {
    theme: root.dataset.theme === 'light' ? 'light' : 'dark',
    text: cssVar(styles, '--txt', FALLBACK_TOKENS.text),
    muted: cssVar(styles, '--muted', FALLBACK_TOKENS.muted),
    faint: cssVar(styles, '--faint', FALLBACK_TOKENS.faint),
    chartText: cssVar(styles, '--chart-text', FALLBACK_TOKENS.chartText),
    chartMuted: cssVar(styles, '--chart-muted', FALLBACK_TOKENS.chartMuted),
    chartGrid: cssVar(styles, '--chart-grid', FALLBACK_TOKENS.chartGrid),
    chartAxis: cssVar(styles, '--chart-axis', FALLBACK_TOKENS.chartAxis),
    chartBar: cssVar(styles, '--chart-bar', FALLBACK_TOKENS.chartBar),
    chartBarCurrent: cssVar(styles, '--chart-bar-current', FALLBACK_TOKENS.chartBarCurrent),
    chartBarMuted: cssVar(styles, '--chart-bar-muted', FALLBACK_TOKENS.chartBarMuted),
    chartBarFaint: cssVar(styles, '--chart-bar-faint', FALLBACK_TOKENS.chartBarFaint),
    chartBarFaintCurrent: cssVar(styles, '--chart-bar-faint-current', FALLBACK_TOKENS.chartBarFaintCurrent),
    chartTooltipBg: cssVar(styles, '--chart-tooltip-bg', FALLBACK_TOKENS.chartTooltipBg),
    chartTooltipBorder: cssVar(styles, '--chart-tooltip-border', FALLBACK_TOKENS.chartTooltipBorder),
    chartPointer: cssVar(styles, '--chart-pointer', FALLBACK_TOKENS.chartPointer),
    chartPointBorder: cssVar(styles, '--chart-point-border', FALLBACK_TOKENS.chartPointBorder),
    progressMid: cssVar(styles, '--progress-mid', FALLBACK_TOKENS.progressMid),
    progressGold: cssVar(styles, '--progress-gold', FALLBACK_TOKENS.progressGold),
    accentStart: cssVar(styles, '--accent-start', FALLBACK_TOKENS.accentStart),
    accentMid: cssVar(styles, '--accent-mid', FALLBACK_TOKENS.accentMid),
    accentEnd: cssVar(styles, '--accent-end', FALLBACK_TOKENS.accentEnd),
    accentLine: cssVar(styles, '--accent-line', FALLBACK_TOKENS.accentLine),
    accentGradientX: cssVar(styles, '--accent-gradient-x', FALLBACK_TOKENS.accentGradientX),
    accentGradientY: cssVar(styles, '--accent-gradient-y', FALLBACK_TOKENS.accentGradientY),
    semanticRisk: cssVar(styles, '--semantic-risk', FALLBACK_TOKENS.semanticRisk),
    semanticGoal: cssVar(styles, '--semantic-goal', FALLBACK_TOKENS.semanticGoal),
    semanticCapacity: cssVar(styles, '--semantic-capacity', FALLBACK_TOKENS.semanticCapacity),
    semanticSuccessMuted: cssVar(styles, '--semantic-success-muted', FALLBACK_TOKENS.semanticSuccessMuted),
    chartCyan: cssVar(styles, '--chart-cyan', FALLBACK_TOKENS.chartCyan),
    chartActualBarTop: cssVar(styles, '--chart-actual-bar-top', FALLBACK_TOKENS.chartActualBarTop),
    chartActualBarBottom: cssVar(styles, '--chart-actual-bar-bottom', FALLBACK_TOKENS.chartActualBarBottom),
    chartTargetBar: cssVar(styles, '--chart-target-bar', FALLBACK_TOKENS.chartTargetBar),
    chartRateLine: cssVar(styles, '--chart-rate-line', FALLBACK_TOKENS.chartRateLine),
    chartRiskPoint: cssVar(styles, '--chart-risk-point', FALLBACK_TOKENS.chartRiskPoint),
    chartGoalLine: cssVar(styles, '--chart-goal-line', FALLBACK_TOKENS.chartGoalLine),
  };
}

export function useThemeTokens() {
  const [tokens, setTokens] = useState(readThemeTokens);

  useEffect(() => {
    const update = () => setTokens(readThemeTokens());
    const observer = new MutationObserver(update);

    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    window.addEventListener('storage', update);
    update();

    return () => {
      observer.disconnect();
      window.removeEventListener('storage', update);
    };
  }, []);

  return tokens;
}

const THEME_STORAGE_KEY = 'ceo-dashboard-theme';

// 主题开关：优先读本地存储，其次跟随系统偏好；切换时写回 data-theme 与本地存储。
export function useDashboardTheme() {
  const [theme, setTheme] = useState(() => {
    if (typeof window === 'undefined') return 'dark';
    try {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'light' || stored === 'dark') return stored;
    } catch {
      // 本地存储不可用时跟随系统
    }
    return window.matchMedia?.('(prefers-color-scheme: light)')?.matches ? 'light' : 'dark';
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // 存储被禁用时仅应用到当前文档
    }
  }, [theme]);

  function toggleTheme() {
    setTheme((current) => (current === 'light' ? 'dark' : 'light'));
  }

  return { theme, toggleTheme };
}
