import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as format from './lib/format.js';
import {
  channelCompletionBarBackground,
  shouldUseChannelCompletionWarnFill,
} from './lib/channelCompletionBar.js';

const monthlyTrendSource = readFileSync(new URL('./components/MonthlyTrend.jsx', import.meta.url), 'utf8');
const deliverySource = readFileSync(new URL('./components/DeliveryPanel.jsx', import.meta.url), 'utf8');
const deliveryCss = readFileSync(new URL('./components/DeliveryPanel.css', import.meta.url), 'utf8');
const openingMetricSource = readFileSync(new URL('./components/OpeningMetricCards.jsx', import.meta.url), 'utf8');

test('uses rose risk below 80, silver rose from 80 to 99, and champagne at 100 percent or above', () => {
  assert.equal(format.progressColor(79.9, format.COLOR.good, format.COLOR.gold), format.COLOR.warn);
  assert.equal(format.progressColor(60, format.COLOR.good, format.COLOR.gold), format.COLOR.warn);
  assert.equal(format.progressColor(53.8, format.COLOR.good, format.COLOR.gold), format.COLOR.warn);
  assert.equal(format.progressFill(79.9, '#E4B8D7'), format.COLOR.warnFill);
  assert.equal(format.progressFill(70, '#E4B8D7'), format.COLOR.warnFill);
  assert.equal(format.progressColor(80, format.COLOR.good, format.COLOR.gold), format.COLOR.good);
  assert.equal(format.progressColor(99.9, format.COLOR.good, format.COLOR.gold), format.COLOR.good);
  assert.equal(format.progressFill(80, '#E4B8D7'), format.COLOR.goodFill);
  assert.equal(format.progressFill(99.9, '#E4B8D7'), format.COLOR.goodFill);
  assert.equal(format.progressColor(100, format.COLOR.good, format.COLOR.gold), format.COLOR.gold);
  assert.equal(format.progressColor(106.7, format.COLOR.good, format.COLOR.gold), format.COLOR.gold);
  assert.equal(format.progressColor(118, format.COLOR.good, format.COLOR.gold), format.COLOR.gold);
  assert.equal(format.progressFill(100, '#E4B8D7'), format.COLOR.goldFill);
  assert.equal(format.progressFill(106.7, '#E4B8D7'), format.COLOR.goldFill);
  assert.equal(format.progressFill(118, '#E4B8D7'), format.COLOR.goldFill);
});

test('formats falling values and under-target gaps as risk deltas', () => {
  assert.equal(format.deltaColor(-13), format.COLOR.warn);
  assert.equal(format.fmtDelta(-13), '↓13%');
  assert.equal(format.fmtDelta(12.5), '↑12.5%');
  assert.equal(typeof format.riskAdjustedDelta, 'function');
  assert.equal(format.riskAdjustedDelta({ progress: 53.8, gap: 2680, delta: 13 }), -13);
  assert.equal(format.riskAdjustedDelta({ progress: 83.8, gap: 94, delta: 12.5 }), -12.5);
  assert.equal(format.riskAdjustedDelta({ progress: 100, gap: 0, delta: 12.5 }), 12.5);
});

test('layers target behind recovered and avoids current-month highlight in the monthly trend', () => {
  assert.match(monthlyTrendSource, /import \{ isRiskCompletion \} from '\.\.\/lib\/format';/);
  assert.doesNotMatch(monthlyTrendSource, /function recoveredBarColor/);
  assert.doesNotMatch(monthlyTrendSource, /function isCurrentTrendMonth/);
  assert.doesNotMatch(monthlyTrendSource, /function currentMonthBarColor/);
  assert.doesNotMatch(monthlyTrendSource, /value === '6月' \? tokens\.chartText/);
  assert.match(monthlyTrendSource, /function actualBarColor\(tokens\)/);
  assert.match(monthlyTrendSource, /function targetBarColor\(tokens\)/);
  // 目标：背景宽柱，淡灰紫低透明，后退
  assert.match(monthlyTrendSource, /return tokens\.chartActualBarBottom;/);
  assert.match(monthlyTrendSource, /name: '目标',[\s\S]*?type: 'bar'[\s\S]*?barWidth: 24,[\s\S]*?color: targetBarColor\(tokens\),[\s\S]*?opacity: targetOpacity/);
  // 回款：前景窄柱，银紫玫瑰渐变，与目标重叠
  assert.match(monthlyTrendSource, /name: '回款',[\s\S]*?type: 'bar'[\s\S]*?barWidth: 12,[\s\S]*?barGap: '-100%'[\s\S]*?color: actualBarColor\(tokens\)/);
  assert.doesNotMatch(monthlyTrendSource, /name:\s*'回款'[\s\S]*?COLOR\.warn/);
  // 完成率：细线+圆点，y 轴超 100% 自动扩展，100% 基准线
  assert.match(monthlyTrendSource, /max: rateAxisMax/);
  assert.match(monthlyTrendSource, /Math\.ceil\(maxCompletion \/ 10\) \* 10/);
  assert.match(monthlyTrendSource, /data: \[\{ yAxis: 100 \}\]/);
  // 点位保留风险/目标/常规三态语义
  assert.match(monthlyTrendSource, /function completionPointColor\(value, tokens\)/);
  assert.match(monthlyTrendSource, /isRiskCompletion\(value\) \? tokens\.chartRiskPoint/);
  assert.match(monthlyTrendSource, /Number\(value\) >= 100 \? tokens\.semanticGoal : tokens\.chartRateLine/);
  assert.match(monthlyTrendSource, /itemStyle:\s*\{ color: \(\{ value \} = \{\}\) => completionPointColor\(value, tokens\)/);
  assert.match(monthlyTrendSource, /label:\s*\{[\s\S]*?color: \(\{ value \} = \{\}\) => completionPointColor\(value, tokens\)/);
  // ECharts 给 null 数据点的样式回调传 undefined 而非 {value:null}，解构必须带默认值兜底，否则整页崩白屏
  assert.match(monthlyTrendSource, /symbolSize:\s*value => \(isRiskCompletion\(value\) \? 9 : 7\)/);
  assert.match(monthlyTrendSource, /fontWeight:\s*\(\{ value \} = \{\}\) => \(isRiskCompletion\(value\) \? 850 : 650\)/);
});

test('keeps channel progress bars on the established completion risk rule', () => {
  assert.equal(
    channelCompletionBarBackground({ key: 'east', completion: 70 }, '#E4B8D7'),
    format.COLOR.warnFill
  );
  assert.equal(
    channelCompletionBarBackground({ key: 'agent', completion: 79.9 }, '#E4B8D7'),
    format.COLOR.warnFill
  );
  assert.equal(
    channelCompletionBarBackground({ key: 'online', completion: 100 }, '#E4B8D7'),
    format.COLOR.goodFill
  );
  assert.equal(
    channelCompletionBarBackground({ key: 'online', completion: 112.3 }, '#E4B8D7'),
    format.COLOR.goodFill
  );
  assert.equal(
    channelCompletionBarBackground({ key: 'online', completion: 120 }, '#E4B8D7'),
    format.COLOR.goldFill
  );
  assert.equal(shouldUseChannelCompletionWarnFill({ key: 'east', completion: 70, warn: true }), true);
});

test('uses restrained semantic colors for presale trial improvements, risk, amount, and capacity', () => {
  assert.match(deliverySource, /label="风险及超期用户"[\s\S]*?tone="risk"/);
  assert.match(deliverySource, /className=\{`dlv-slope dlv-slope--\$\{tone\}`\}/);
  assert.match(deliverySource, /className=\{`dlv-slope__result dlv-slope__result--\$\{tone\}`\}/);
  assert.match(deliverySource, /const tone = safeTone\(row\.statusTone\);/);
  assert.match(deliverySource, /function buildConversionTrendOption[\s\S]*?tokens\.chartCyan[\s\S]*?tokens\.accentMid/);
  // 成交渠道构成的比例条是分类信息不是健康度，只能用品牌紫，不得落到绿/红语义色上
  assert.match(deliveryCss, /\.dlv-conversion-share__bar\s*\{[\s\S]*?background: var\(--accent-mid\);/);
  assert.match(deliveryCss, /\.dlv-conversion-count\s*\{\s*color:\s*var\(--accent-mid\);/);
  // 存量条与成交版本图例只许用主题 token，不得引入新的裸色值
  assert.match(deliveryCss, /\.dlv-inventory__seg--good,\s*\n\.dlv-inventory__dot--good \{ background: var\(--accent-mid\); \}/);
  // 图例色改由组件按 VERSION_COLORS 内联给出，与环图扇形共用同一个下标
  assert.doesNotMatch(deliveryCss, /\.dlv-version-share-swatch--\d/);
  assert.match(deliverySource, /className="dlv-version-share-swatch" style=\{\{ background: versionColor\(index, tokens\) \}\}/);
  // 已流失走玫红，不能和「当前在试」的天蓝挤在同一个蓝色区间里
  assert.match(deliveryCss, /\.dlv-inventory__seg--risk,\s*\n\.dlv-inventory__dot--risk \{ background: var\(--semantic-risk\); \}/);
  assert.match(deliveryCss, /\.dlv-kpi--risk \.dlv-kpi__value strong\s*\{\s*color:\s*var\(--semantic-risk\);\s*\}/);
  assert.match(deliveryCss, /\.dlv-money\s*\{\s*color:\s*var\(--accent-gold-soft\) !important;\s*\}/);
  assert.match(deliveryCss, /\.dlv-overdue\s*\{\s*color:\s*var\(--semantic-risk\) !important;\s*\}/);
  assert.match(deliveryCss, /\.dlv-slope--good\s*\{\s*color:\s*var\(--semantic-success-muted\);\s*\}/);
  assert.match(deliveryCss, /\.dlv-slope--risk\s*\{\s*color:\s*var\(--semantic-risk\);\s*\}/);
  assert.match(deliveryCss, /\.dlv-slope__result--good\s*\{\s*color:\s*var\(--semantic-success-muted\);\s*\}/);
  assert.match(deliveryCss, /\.dlv-slope__result--risk\s*\{\s*color:\s*var\(--semantic-risk\);\s*\}/);
  assert.match(deliveryCss, /\.dlv-status--good\s*\{[\s\S]*?color:\s*var\(--semantic-success-muted\);[\s\S]*?9%, transparent[\s\S]*?24%, transparent/);
  assert.match(deliveryCss, /\.dlv-status--risk\s*\{[\s\S]*?color:\s*var\(--semantic-risk\);[\s\S]*?9%, transparent[\s\S]*?24%, transparent/);
  assert.match(deliveryCss, /\.dlv-load-bar\s*\{[\s\S]*?var\(--semantic-capacity\) 12%, transparent[\s\S]*?var\(--semantic-capacity\) 16%, transparent/);
  assert.match(deliveryCss, /\.dlv-load-bar > span\s*\{[\s\S]*?background:\s*var\(--semantic-capacity\)/);
  assert.doesNotMatch(deliverySource, /dlv-compare-gauge|dlv-compare-delta/);
  assert.doesNotMatch(deliverySource, /超额交付|交付预警|客户均价|目标未配置/);
});

// 开户卡展示的是户数增减而不是百分比，但涨跌箭头仍必须走共享实现，
// 不能在组件里写死方向。
test('uses shared delta formatting in opening-account cards instead of a hardcoded up arrow', () => {
  assert.match(openingMetricSource, /import \{ deltaArrow \} from '\.\.\/lib\/format';/);
  assert.match(openingMetricSource, /\$\{deltaArrow\(count\)\}\$\{Math\.abs\(count\)\}/);
  assert.match(openingMetricSource, /\{formatDeltaCount\(metric\.delta\)\}/);
  assert.doesNotMatch(openingMetricSource, /▲ \{formatDelta\(metric\.delta\)\}/);
  // 百分号会把个位数基数的 +1 显示成 +100%，这正是要避免的。
  assert.doesNotMatch(openingMetricSource, /fmtDelta\(/);
});
