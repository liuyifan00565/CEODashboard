import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CATEGORICAL, CATEGORICAL_LIGHT } from './lib/theme.js';

const COMPONENT_SOURCES = [
  'components/VersionFinancePanel.jsx',
  'components/ChannelSourcePanel.jsx',
  'components/ComputeUsagePage.jsx',
  'components/OperatingOverview.jsx',
  'components/DeliveryPanel.jsx',
].map((path) => [path, readFileSync(new URL(`./${path}`, import.meta.url), 'utf8')]);

const deliverySource = COMPONENT_SOURCES.find(([path]) => path.endsWith('DeliveryPanel.jsx'))[1];
const operatingSource = COMPONENT_SOURCES.find(([path]) => path.endsWith('OperatingOverview.jsx'))[1];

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

// 同一个渠道在整个驾驶舱里必须是同一个颜色，否则 CEO 在总览记住的「线上=紫」到售前页就不成立
test('presale channel colors match the operating overview channel colors', () => {
  for (const channel of ['online', 'south', 'east', 'agent']) {
    const overview = operatingSource.match(new RegExp(`${channel}: \\{ color: CATEGORICAL\\.(\\w+)`))?.[1];
    const delivery = deliverySource.match(new RegExp(`${channel}: CATEGORICAL\\.(\\w+)`))?.[1];
    assert.ok(overview, `operating overview must define a color for ${channel}`);
    assert.equal(delivery, overview, `${channel} must use the same categorical hue on both pages`);
  }
  assert.match(deliverySource, /unassigned: CATEGORICAL\.slate/, '待归属固定中性灰');
});

// 原先环图色板只有 4 个色、按下标取模，5 个渠道时「待归属」回卷成「线上」的同一个紫
test('presale ring palettes never repeat a hue within one chart', () => {
  const paletteOf = (name) => {
    const body = deliverySource.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`))?.[1];
    assert.ok(body, `${name} must exist in DeliveryPanel`);
    return body.match(/CATEGORICAL(?:_LIGHT)?\.(\w+)/g).map((entry) => entry.split('.')[1]);
  };

  for (const name of ['VERSION_COLORS', 'VERSION_COLORS_LIGHT']) {
    const hues = paletteOf(name);
    assert.equal(new Set(hues).size, hues.length, `${name} repeats a hue: ${hues.join(', ')}`);
    assert.ok(hues.length >= 7, `${name} must cover the 8 product versions without wrapping`);
  }

  for (const [mapName, overflowName] of [['CHANNEL_COLORS', 'CHANNEL_OVERFLOW_COLORS'], ['CHANNEL_COLORS_LIGHT', 'CHANNEL_OVERFLOW_COLORS_LIGHT']]) {
    const body = deliverySource.match(new RegExp(`const ${mapName} = \\{([\\s\\S]*?)\\};`))[1];
    const mapped = body.match(/CATEGORICAL(?:_LIGHT)?\.(\w+)/g).map((entry) => entry.split('.')[1]);
    const overflow = paletteOf(overflowName);
    const combined = [...mapped, ...overflow];
    assert.equal(new Set(combined).size, combined.length, `${mapName} + ${overflowName} repeat a hue: ${combined.join(', ')}`);
  }
});
