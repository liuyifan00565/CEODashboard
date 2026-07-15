import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const monthlyTrendSource = readFileSync(new URL('./components/MonthlyTrend.jsx', import.meta.url), 'utf8');

test('keeps the monthly trend canvas stable when dashboard state changes', () => {
  assert.match(monthlyTrendSource, /import \{ useMemo, useState \} from 'react';/);
  assert.match(
    monthlyTrendSource,
    /}, \[dim, channelKey, tokens\]\);/,
  );
  assert.match(monthlyTrendSource, /function buildBarTrendOption\(\{ trend, labelKey, tokens \}\) \{[\s\S]*?animation:\s*false,/);
  assert.match(monthlyTrendSource, /function buildDayTrend\(\) \{/);
  assert.match(
    monthlyTrendSource,
    /if \(dim === 'day'\) return buildBarTrendOption\(\{ trend: buildDayTrend\(\), labelKey: 'day', tokens \}\);/,
  );
});

test('renders the completion-rate line with a restrained stable glow', () => {
  const completionSeries = monthlyTrendSource.match(/name:\s*'完成率',[\s\S]*?data:\s*completion\.map/);
  assert.ok(completionSeries, 'completion-rate series should exist');
  assert.match(completionSeries[0], /shadowBlur:\s*6/);
  assert.match(completionSeries[0], /shadowColor:\s*'rgba\(185, 182, 232, 0\.36\)'/);
});
