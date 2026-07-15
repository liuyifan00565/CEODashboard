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
  chartBar: '#8E86FF',
  chartBarCurrent: '#8E86FF',
  chartBarMuted: 'rgba(184,156,255,.22)',
  chartBarFaint: 'rgba(148,163,184,.18)',
  chartBarFaintCurrent: 'rgba(184,156,255,.16)',
  chartTooltipBg: 'rgba(9,14,28,.88)',
  chartTooltipBorder: 'rgba(255,255,255,.12)',
  chartPointer: 'rgba(184,156,255,.07)',
  chartPointBorder: '#060914',
  progressMid: '#8E86FF',
  progressGold: '#C9A96B',
  accentStart: '#8E86FF',
  accentMid: '#B89CFF',
  accentEnd: '#E4B8D7',
  accentLine: '#D9D1FF',
  accentGradientX: 'linear-gradient(90deg,#8E86FF 0%,#B89CFF 46%,#E4B8D7 100%)',
  accentGradientY: 'linear-gradient(180deg,#B89CFF 0%,#8E86FF 100%)',
  semanticRisk: '#F06A8B',
  semanticGoal: '#C9A96B',
  semanticCapacity: '#7EA7FF',
  semanticSuccessMuted: '#A6C878',
  chartCyan: '#62C3CD',
  chartActualBarTop: '#B89CFF',
  chartActualBarBottom: '#8E86FF',
  chartTargetBar: 'rgba(255,255,255,0.13)',
  chartRateLine: '#B9B6E8',
  chartRiskPoint: '#F06A8B',
  chartGoalLine: '#C9A96B',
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
