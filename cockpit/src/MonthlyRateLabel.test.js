import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const deliveryPanelSource = readFileSync(new URL('./components/DeliveryPanel.jsx', import.meta.url), 'utf8');

// 「月度成交率」图分上下两格共用一条成交月轴，各回答一个问题：
// 上格线性、按试用账龄堆叠 —— 分母由什么构成；
// 下格对数、分母与分子并排 —— 52 对 1296 差 25 倍，只有对数能装进同一根刻度里比高矮。
const monthlyRateSource = deliveryPanelSource.slice(
  deliveryPanelSource.indexOf('function buildMonthlyRateOption'),
  deliveryPanelSource.indexOf('function buildConversionTrendOption'),
);

test('下格是对数刻度，分母与分子并排画在同一根刻度上', () => {
  assert.match(monthlyRateSource, /gridIndex: 1,\s*\n\s*type: 'log'/, '下格必须是对数轴');
  assert.match(monthlyRateSource, /min: 1/, '对数轴没有 0 的位置，下限固定为 1');
  for (const name of ['可能成交合计', '当月成交']) {
    const series = monthlyRateSource.slice(monthlyRateSource.indexOf(`name: '${name}'`));
    assert.match(series.slice(0, 400), /xAxisIndex: 1,\s*\n\s*yAxisIndex: 2/, `${name} 要落在下格的对数轴上`);
  }
  // 0 给 null 留空，不能给 0 或 1 假装有值
  assert.match(monthlyRateSource, /row\.pool > 0 \? row\.pool : null/);
  assert.match(monthlyRateSource, /row\.deals > 0 \? row\.deals : null/);
});

test('账龄堆叠留在上格线性刻度，不进对数格', () => {
  const bandSeries = monthlyRateSource.slice(
    monthlyRateSource.indexOf('...bands.map('),
    monthlyRateSource.indexOf("name: '当月成交率'"),
  );
  // 堆叠是加法、对数不是：段高放到对数轴上不再与数值成比例，靠上的小段会显得和大段一样厚
  assert.match(bandSeries, /stack: 'pool'/);
  assert.match(bandSeries, /xAxisIndex: 0,\s*\n\s*yAxisIndex: 0/, '堆叠必须留在线性的上格');
  assert.doesNotMatch(bandSeries, /yAxisIndex: 2/);
  assert.doesNotMatch(bandSeries, /label:/, '分母柱上不挂成交数标签，关掉那一档数字就没了');
});

test('两格共用一条成交月轴，左右边距与队列图一致才对得齐', () => {
  // containLabel 会按轴标签宽度收绘图区：一边最大 500、另一边 1800，列就错开了；
  // 而且下格给了 containLabel 会被收成 0 高度，柱子根本画不出来。
  assert.match(monthlyRateSource, /\{ \.\.\.PAIRED_TREND_GRID, bottom: '48%' \}/);
  assert.match(monthlyRateSource, /left: PAIRED_TREND_GRID\.left/);
  assert.match(monthlyRateSource, /right: PAIRED_TREND_GRID\.right/);
  assert.match(monthlyRateSource, /containLabel: false/);
  assert.match(monthlyRateSource, /axisPointer: \{ link: \[\{ xAxisIndex: 'all' \}\] \}/, '两格的十字线要联动');
  assert.match(deliveryPanelSource, /const PAIRED_TREND_GRID = \{[^}]*containLabel: false[^}]*\}/);
});

test('下格两根柱都进图例；上格不重复画月份标签', () => {
  assert.match(
    monthlyRateSource,
    /data: \[\.\.\.bands\.map\(\(band\) => band\.name\), '可能成交合计', '当月成交', '当月成交率'\]/,
  );
  assert.match(monthlyRateSource, /gridIndex: 0,\s*\n\s*type: 'category',[\s\S]*?axisLabel: \{ show: false \}/);
});
