import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CATEGORICAL, CATEGORICAL_LIGHT } from './lib/theme.js';

const COMPONENT_SOURCES = [
  'components/VersionFinancePanel.jsx',
  'components/ChannelSourcePanel.jsx',
  'components/ComputeUsagePage.jsx',
  'components/OperatingOverview.jsx',
].map((path) => [path, readFileSync(new URL(`./${path}`, import.meta.url), 'utf8')]);

test('locks the shared categorical palette values', () => {
  assert.deepEqual(CATEGORICAL, {
    violet: '#8A63F5',
    cyan: '#2E9BDE',
    magenta: '#C93FA5',
    indigo: '#4F5BE8',
    amber: '#C9822E',
    blue: '#3B82F6',
    slate: '#8B93A7',
    slateDim: '#68748A',
    violetSoft: '#9B7BFF',
    slateFaint: 'rgba(148, 163, 184, .18)',
  });
  assert.deepEqual(CATEGORICAL_LIGHT, {
    violet: '#6D3AE3',
    cyan: '#0C74AB',
    magenta: '#B72E92',
    indigo: '#4338CA',
    amber: '#A56A16',
    blue: '#1D4ED8',
    slate: '#64748B',
    slateDim: '#94A3B8',
  });
});

test('keeps healthy green and risk rose out of the categorical palette', () => {
  const all = [...Object.values(CATEGORICAL), ...Object.values(CATEGORICAL_LIGHT)];
  for (const value of all) {
    assert.doesNotMatch(value, /3BAE6E|52B788|D6536E/i, `categorical color ${value} must not reuse status hues`);
  }
});

test('chart components take categorical colors from the shared palette, not raw hexes', () => {
  const rawCategoricalHex = /#(8A63F5|2E9BDE|C93FA5|4F5BE8|C9822E|3B82F6|8B93A7|68748A|6D3AE3|0C74AB|B72E92|4338CA|A56A16|1D4ED8|64748B|94A3B8)/i;
  for (const [path, source] of COMPONENT_SOURCES) {
    assert.doesNotMatch(source, rawCategoricalHex, `${path} must import CATEGORICAL/CATEGORICAL_LIGHT instead of hardcoding hexes`);
  }
});
