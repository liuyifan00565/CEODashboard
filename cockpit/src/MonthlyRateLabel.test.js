import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const deliveryPanelSource = readFileSync(new URL('./components/DeliveryPanel.jsx', import.meta.url), 'utf8');

// 「月度成交率」图上的当月成交数只能挂在自己那条不可切换的散点上。
// 挂在任何一档柱子上，legend 里关掉那一档，数字就跟着消失——而它描述的是整根柱，
// 跟某一档的显隐无关。这条曾经挂在「本月新开」上，关掉该档数字就没了。
const monthlyRateSource = deliveryPanelSource.slice(
  deliveryPanelSource.indexOf('function buildMonthlyRateOption'),
  deliveryPanelSource.indexOf('function buildConversionTrendOption'),
);

test('当月成交数挂在独立散点上，不挂在任何一档柱子上', () => {
  assert.match(monthlyRateSource, /name: '当月成交数',\s*\n\s*type: 'scatter'/);
  // 四档柱子由 bands.map 生成，那段里不许出现 label
  const bandSeries = monthlyRateSource.slice(
    monthlyRateSource.indexOf('...bands.map('),
    monthlyRateSource.indexOf("name: '当月成交率'"),
  );
  assert.doesNotMatch(bandSeries, /label:/, '柱子上不能挂标签，否则关掉那一档数字就没了');
});

test('当月成交数不进图例，因此关不掉；数字标在柱顶上方并避开成交率的点', () => {
  const legendData = monthlyRateSource.match(/data: \[\.\.\.bands\.map\(\(band\) => band\.name\), '当月成交率'\]/);
  assert.ok(legendData, '图例只列四档与成交率，不列成交数散点');
  assert.match(monthlyRateSource, /position: 'top'/);
  // 有成交的月份成交率必然不低，率的点就落在柱顶正上方，不横向让开就必然被压住
  assert.match(monthlyRateSource, /offset: \[-15, 0\]/);
});
