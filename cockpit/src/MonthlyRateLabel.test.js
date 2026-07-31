import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const deliveryPanelSource = readFileSync(new URL('./components/DeliveryPanel.jsx', import.meta.url), 'utf8');

// 「月度成交率」图分上下两格共用一条成交月轴：上格是分母（可能成交，按试用账龄分档），
// 下格是分子（当月成交）自己的刻度。分子只占分母柱高 4%，压在同一刻度上读不出月与月的差别，
// 写成一个数字也只能读单月的值、比不了高矮——所以分子必须是自己一格里的柱子。
const monthlyRateSource = deliveryPanelSource.slice(
  deliveryPanelSource.indexOf('function buildMonthlyRateOption'),
  deliveryPanelSource.indexOf('function buildConversionTrendOption'),
);

test('当月成交是下格里独立一套刻度的柱子，不是挂在分母柱上的标签', () => {
  assert.match(monthlyRateSource, /name: '当月成交',\s*\n\s*type: 'bar'/);
  assert.match(monthlyRateSource, /xAxisIndex: 1,\s*\n\s*yAxisIndex: 2/, '分子走下格自己的 x/y 轴');
  assert.match(monthlyRateSource, /data: trend\.map\(\(row\) => row\.deals\)/);
  // 分母那四档柱子上不许再挂标签：挂谁身上，legend 关掉谁数字就跟着消失
  const bandSeries = monthlyRateSource.slice(
    monthlyRateSource.indexOf('...bands.map('),
    monthlyRateSource.indexOf("name: '当月成交率'"),
  );
  assert.doesNotMatch(bandSeries, /label:/, '分母柱上不能挂成交数标签');
  assert.doesNotMatch(monthlyRateSource, /type: 'scatter'/, '不再用隐形散点挂标签');
});

test('两格共用一条成交月轴，左右边距与队列图一致才对得齐', () => {
  // containLabel 会按轴标签宽度收绘图区：一边最大 500、另一边 1800，列就错开了；
  // 而且下格给了 containLabel 会被收成 0 高度，柱子根本画不出来。
  assert.match(monthlyRateSource, /\{ \.\.\.PAIRED_TREND_GRID, bottom: '34%' \}/);
  assert.match(monthlyRateSource, /left: PAIRED_TREND_GRID\.left/);
  assert.match(monthlyRateSource, /right: PAIRED_TREND_GRID\.right/);
  assert.match(monthlyRateSource, /containLabel: false/);
  assert.match(monthlyRateSource, /axisPointer: \{ link: \[\{ xAxisIndex: 'all' \}\] \}/, '两格的十字线要联动');
  assert.match(deliveryPanelSource, /const PAIRED_TREND_GRID = \{[^}]*containLabel: false[^}]*\}/);
});

test('当月成交进图例，可以单独关掉；上格只画一次月份标签', () => {
  assert.match(
    monthlyRateSource,
    /data: \[\.\.\.bands\.map\(\(band\) => band\.name\), '当月成交', '当月成交率'\]/,
  );
  // 上格与下格是同一条轴，月份标签只在最底下出现一次
  assert.match(monthlyRateSource, /gridIndex: 0,\s*\n\s*type: 'category',[\s\S]*?axisLabel: \{ show: false \}/);
});
