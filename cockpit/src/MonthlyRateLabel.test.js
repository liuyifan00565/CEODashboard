import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const deliveryPanelSource = readFileSync(new URL('./components/DeliveryPanel.jsx', import.meta.url), 'utf8');

// 「月度成交率」是一张图：分母、分子并排画在同一根从 0 起的线性刻度上，成交率一条线。
// 试用账龄四档只进 tooltip，不画成可见系列；画布内图例关掉，改由画布外一行 HTML 驱动。
const monthlyRateSource = deliveryPanelSource.slice(
  deliveryPanelSource.indexOf('function buildMonthlyRateOption'),
  deliveryPanelSource.indexOf('function buildConversionTrendOption'),
);

test('分母与分子并排画在同一根从 0 起的线性刻度上，柱高之比即真实之比', () => {
  // 曾用过对数刻度想让矮的那根「看得见」，结果 25 倍的差距被压成视觉上不到 2 倍，
  // 把很差的转化画得挺好看。宁可分子矮到几乎看不见，也不能把比例画歪。
  assert.doesNotMatch(monthlyRateSource, /type: 'log'/, '不许用对数刻度，它会把比例画歪');
  const poolAxis = monthlyRateSource.slice(
    monthlyRateSource.indexOf('yAxis: ['),
    monthlyRateSource.indexOf("formatter: '{value}%'"),
  );
  assert.match(poolAxis, /type: 'value'/);
  assert.match(poolAxis, /min: 0/, '基线必须是 0，截断基线一样会把比例画歪');
  for (const name of ['可能成交合计', '当月成交']) {
    const series = monthlyRateSource.slice(monthlyRateSource.indexOf(`name: '${name}'`));
    assert.match(series.slice(0, 400), /yAxisIndex: 0/, `${name} 与对方共用同一根刻度`);
  }
  const rate = monthlyRateSource.slice(monthlyRateSource.indexOf("name: '当月成交率'"));
  assert.match(rate.slice(0, 300), /type: 'line'/);
  assert.match(rate.slice(0, 300), /yAxisIndex: 1/, '率走自己的百分比轴');
  // 线性轴上 0 有位置，直接给真值，不再拿 null 绕开
  assert.match(monthlyRateSource, /data: trend\.map\(\(row\) => row\.pool\)/);
  assert.match(monthlyRateSource, /data: trend\.map\(\(row\) => row\.deals\)/);
});

test('只有矮到看不见的分子标数字；分母不标，也不再有 tooltip 末尾的说明行', () => {
  const poolSeries = monthlyRateSource.slice(
    monthlyRateSource.indexOf("name: '可能成交合计'"),
    monthlyRateSource.indexOf("name: '当月成交'"),
  );
  assert.doesNotMatch(poolSeries, /label:/, '24 根柱各顶一个四位数太吵，且会被率的点压住');
  const dealSeries = monthlyRateSource.slice(
    monthlyRateSource.indexOf("name: '当月成交'"),
    monthlyRateSource.indexOf("name: '当月成交率'"),
  );
  assert.match(dealSeries, /label:/, '分子只有分母的 4%，必须标数字');
  assert.doesNotMatch(monthlyRateSource, /MONTH_COVERAGE_NOTE/, 'hover 卡片末尾不再挂说明行');
});

test('试用账龄只出现在 tooltip 里，不画成堆叠柱', () => {
  // 这张图是用来比分子分母的，再叠一层账龄构成会把主对比淹掉
  assert.doesNotMatch(monthlyRateSource, /stack: 'pool'/, '账龄不画成堆叠柱');
  assert.doesNotMatch(monthlyRateSource, /\.\.\.bands\.map\(\(band, index\) => \(\{/, '账龄不再生成柱系列');
  // 但拆分必须还在 tooltip 里
  const tooltip = monthlyRateSource.slice(
    monthlyRateSource.indexOf('tooltip: {'),
    monthlyRateSource.indexOf('xAxis:'),
  );
  assert.match(tooltip, /按试用账龄拆分/);
  assert.match(tooltip, /\.\.\.bands\.map\(\(band\) => \{/, '四档在 tooltip 里逐档展开');
});

test('只画一张图，左右边距与队列图一致才逐列对齐', () => {
  // containLabel 会按 y 轴标签宽度收绘图区：一边最大 500、另一边 1800，列就错开了。
  // top 可以不同（这张图的图例挪到画布外了），left/right 必须来自同一个常量。
  assert.match(monthlyRateSource, /grid: \{ \.\.\.PAIRED_TREND_GRID, top: \d+ \}/);
  assert.doesNotMatch(monthlyRateSource, /grid: \[/, '不再是上下两格');
  assert.match(deliveryPanelSource, /const PAIRED_TREND_GRID = \{[^}]*containLabel: false[^}]*\}/);
});

test('自带图例不画但要留着：selected 仍是系列显隐的开关，由画布外那行 HTML 驱动', () => {
  const legend = monthlyRateSource.slice(
    monthlyRateSource.indexOf('legend: {'),
    monthlyRateSource.indexOf('tooltip: {'),
  );
  assert.match(legend, /show: false/, '画布内图例不画，否则与账龄开关排不到同一行');
  assert.match(legend, /selected: seriesSelected/, 'selected 必须留着，它才是真正的显隐开关');
  assert.match(legend, /data: \['可能成交合计', '当月成交', '当月成交率'\]/);
  // 画布外那行 HTML 的名字必须与 series.name 逐字一致，否则点了没反应
  assert.match(
    deliveryPanelSource,
    /const MONTHLY_SERIES_LEGEND = \[\s*\{ name: '可能成交合计'[\s\S]*?\{ name: '当月成交'[\s\S]*?\{ name: '当月成交率'/,
  );
});

test('分子柱与成交率线不能同色：率低的月份两者都贴着轴，同色就糊在一起', () => {
  const dealSeries = monthlyRateSource.slice(
    monthlyRateSource.indexOf("name: '当月成交'"),
    monthlyRateSource.indexOf("name: '当月成交率'"),
  );
  assert.match(dealSeries, /itemStyle: \{ color: palette\.violet/, '成交用品牌紫');
  assert.doesNotMatch(dealSeries, /palette\.magenta/, '品红整个看板只留给成交率这一族');

  const rateSeries = monthlyRateSource.slice(monthlyRateSource.indexOf("name: '当月成交率'"));
  assert.match(rateSeries.slice(0, 500), /lineStyle: \{ width: 2\.4, color: palette\.magenta \}/);
  // 率的点会压在分子柱上，必须画在柱子之上并描一圈底色边，否则读不出率落在哪
  assert.match(rateSeries.slice(0, 500), /z: 6/);
  assert.match(rateSeries.slice(0, 500), /borderColor: tokens\.chartPointBorder/);

  // 图例上的色块也要跟着改，否则图例与图上对不上
  assert.match(deliveryPanelSource, /\{ name: '当月成交', tone: 'violet' \}/);
  assert.match(deliveryPanelSource, /\{ name: '当月成交率', tone: 'magenta' \}/);
});
