import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const deliveryPanelSource = readFileSync(new URL('./components/DeliveryPanel.jsx', import.meta.url), 'utf8');

// 「月度成交率」是一张图：分母、分子并排画在对数刻度上，成交率一条线。
// 试用账龄四档只进 tooltip，不画成可见系列。
const monthlyRateSource = deliveryPanelSource.slice(
  deliveryPanelSource.indexOf('function buildMonthlyRateOption'),
  deliveryPanelSource.indexOf('function buildConversionTrendOption'),
);

test('分母与分子并排画在同一根对数刻度上，成交率在同一张图里', () => {
  assert.match(monthlyRateSource, /type: 'log'/, '分母分子共用对数轴');
  assert.match(monthlyRateSource, /min: 1/, '对数轴没有 0 的位置，下限固定为 1');
  for (const name of ['可能成交合计', '当月成交']) {
    const series = monthlyRateSource.slice(monthlyRateSource.indexOf(`name: '${name}'`));
    assert.match(series.slice(0, 300), /yAxisIndex: 0/, `${name} 落在对数轴上`);
  }
  const rate = monthlyRateSource.slice(monthlyRateSource.indexOf("name: '当月成交率'"));
  assert.match(rate.slice(0, 300), /type: 'line'/);
  assert.match(rate.slice(0, 300), /yAxisIndex: 1/, '率走自己的百分比轴，对数柱高相除得不到它');
  // 0 给 null 留空，不能给 0 或 1 假装有值
  assert.match(monthlyRateSource, /row\.pool > 0 \? row\.pool : null/);
  assert.match(monthlyRateSource, /row\.deals > 0 \? row\.deals : null/);
});

test('试用账龄只出现在 tooltip 里，不画成堆叠柱', () => {
  // 堆叠是加法、对数不是：段高放到对数轴上不再与数值成比例，靠上的小段会显得和大段一样厚
  assert.doesNotMatch(monthlyRateSource, /stack: 'pool'/, '账龄不能在对数图上堆叠');
  assert.doesNotMatch(monthlyRateSource, /\.\.\.bands\.map\(\(band, index\) => \(\{/, '账龄不再生成柱系列');
  // 但拆分必须还在 tooltip 里
  const tooltip = monthlyRateSource.slice(
    monthlyRateSource.indexOf('tooltip: {'),
    monthlyRateSource.indexOf('xAxis:'),
  );
  assert.match(tooltip, /按试用账龄拆分/);
  assert.match(tooltip, /\.\.\.bands\.map\(\(band\) => \{/, '四档在 tooltip 里逐档展开');
});

test('只画一张图，边距与队列图一致才逐列对齐', () => {
  // containLabel 会按 y 轴标签宽度收绘图区：一边最大 500、另一边 10000，列就错开了
  assert.match(monthlyRateSource, /grid: PAIRED_TREND_GRID/);
  assert.doesNotMatch(monthlyRateSource, /grid: \[/, '不再是上下两格');
  assert.match(deliveryPanelSource, /const PAIRED_TREND_GRID = \{[^}]*containLabel: false[^}]*\}/);
});

test('图例只剩三项，都可单独关掉', () => {
  assert.match(monthlyRateSource, /data: \['可能成交合计', '当月成交', '当月成交率'\]/);
});
