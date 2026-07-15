import { progressGradient, isRiskCompletion } from './format.js';

const FOUR_REGION_CHANNEL_KEYS = new Set(['online', 'south', 'east', 'agent']);

export function isFourRegionChannel(channelKey) {
  return FOUR_REGION_CHANNEL_KEYS.has(channelKey);
}

export function channelCompletionBarBackground(row, midColor) {
  const pct = Number(row?.completion) || 0;
  const visualPct = pct >= 120 ? pct : Math.min(pct, 99.9);

  return progressGradient(visualPct, midColor);
}

export function shouldUseChannelCompletionWarnFill(row) {
  const pct = Number(row?.completion);
  return Boolean(row?.warn) || (Number.isFinite(pct) && isRiskCompletion(pct));
}
