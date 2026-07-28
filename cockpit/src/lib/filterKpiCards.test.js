import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_FILTER_RANGE,
  formatDateRangeLabel,
  getFilteredKpiCards,
  resolveDefaultFilterRange,
} from './filterKpiCards.js';

function byKey(cards, key) {
  return cards.find((card) => card.key === key);
}

function expectNoMainCardDateRange(cards) {
  for (const card of cards) {
    assert.doesNotMatch(String(card.sub ?? ''), /\d{4}-\d{2}-\d{2} 至 \d{4}-\d{2}-\d{2}/);
  }
}

test('keeps full-month filters aligned with the existing mock KPI values', () => {
  const cards = getFilteredKpiCards({ dim: 'month', dateRange: ['2026-06-01', '2026-06-30'] });
  const recovered = byKey(cards, 'month');
  const renewal = byKey(cards, 'renewal');

  assert.equal(recovered.value, 486);
  assert.equal(recovered.progress, 83.8);
  assert.equal(recovered.delta, 12.5);
  expectNoMainCardDateRange(cards);
  assert.equal(renewal.value, 75.4);
});

test('places monthly and annual target labels on the same subtitle line as their amounts', () => {
  const cards = getFilteredKpiCards({ dim: 'month', dateRange: ['2026-06-01', '2026-06-30'] });
  const recovered = byKey(cards, 'month');
  const annual = byKey(cards, 'year');

  assert.equal(recovered.sub, '月度目标 580 万');
  assert.equal(annual.sub, '年度目标 5800 万');
  assert.equal(annual.progressLabel, '年度累计完成率');
  assert.notEqual(annual.progressLabel, '月度累计完成率');
  assert.doesNotMatch(recovered.sub, / · /);
  assert.doesNotMatch(annual.sub, / · /);
});

// 费比 = 费用 ÷ 不含税回款：156 ÷ (486 ÷ 1.06) = 34.0%。
test('shows the tax-exclusive cost ratio percentage as the main value on the cost card', () => {
  const cards = getFilteredKpiCards({ dim: 'month', dateRange: ['2026-06-01', '2026-06-30'] });
  const cost = byKey(cards, 'cost');

  assert.equal(cost.value, 156);
  assert.equal(cost.unit, '万');
  assert.equal(cost.displayValue, 34);
  assert.equal(cost.displayUnit, '%');
  assert.equal(cost.displayDecimals, 1);
  assert.match(cost.sub, /全渠道费用 156 万/);
  assert.match(cost.sub, /费比 34%/);
});

test('marks channel cost cards as current channel investment with all-channel total context', () => {
  const cards = getFilteredKpiCards({ dim: 'month', dateRange: ['2026-06-01', '2026-06-30'], channel: 'online' });
  const cost = byKey(cards, 'cost');

  // 渠道投入取 all-inclusive 费用（运营 48 + 人力 24），与实时快照口径一致，也与全渠道总投入同口径对比。
  assert.equal(cost.value, 72);
  assert.match(cost.sub, /当前渠道投入 72 万/);
  assert.match(cost.sub, /全渠道总投入 156 万/);
});

test('adds visible card text to KPI search keywords so fees can be located', () => {
  const cards = getFilteredKpiCards({ dim: 'month', dateRange: ['2026-06-01', '2026-06-30'] });
  const cost = byKey(cards, 'cost');

  assert.ok(cost.keywords.some((keyword) => String(keyword).includes('费用')));
  assert.ok(cost.keywords.some((keyword) => String(keyword).includes('全渠道费用 156 万')));
});

test('adds fused operating overview section text to KPI search keywords', () => {
  const cards = getFilteredKpiCards({ dim: 'month', dateRange: ['2026-06-01', '2026-06-30'] });
  const month = byKey(cards, 'month');
  const annual = byKey(cards, 'year');

  assert.ok(month.keywords.includes('本月回款总览'));
  assert.ok(!month.keywords.some((keyword) => String(keyword).endsWith('经营进度')));
  assert.ok(month.keywords.includes('点击查看近期明细'));
  assert.ok(month.keywords.includes('风险'));
  assert.ok(month.keywords.includes('未完成'));
  assert.ok(!month.keywords.includes('查看近期明细'));
  assert.ok(!month.keywords.includes('风险渠道'));
  assert.ok(month.keywords.includes('完成率 70%'));
  assert.ok(!month.keywords.includes('本月回款结构'));
  assert.ok(month.keywords.includes('经营情况'));
  assert.ok(month.keywords.includes('实际回款'));
  assert.ok(month.keywords.includes('目标回款'));
  assert.ok(month.keywords.includes('超额完成'));
  assert.ok(!month.keywords.includes('时间进度'));
  assert.ok(!month.keywords.includes('月目标进度'));
  assert.ok(!month.keywords.includes('领先 7.1%'));
  assert.ok(!month.keywords.includes('本月目标完成情况'));
  assert.ok(annual.keywords.includes('年度回款总览'));
  assert.ok(annual.keywords.includes('年度累计回款'));
  assert.ok(annual.keywords.includes('年度回款结构'));
  assert.ok(annual.keywords.includes('年度完成率'));
  assert.ok(annual.keywords.includes('年目标完成率'));
  assert.ok(annual.keywords.includes('剩余目标'));
  assert.ok(annual.keywords.includes('点击查看年度拆解'));
  assert.ok(annual.keywords.includes('年度目标进度'));
  assert.ok(annual.keywords.includes('未完成'));
  assert.ok(!annual.keywords.includes('查看年度拆解'));
  assert.ok(annual.keywords.includes('时间进度 50.0%'));
  assert.ok(annual.keywords.includes('高于线性进度 3.8pp'));
  assert.ok(annual.keywords.includes('后续月均需完成 447万'));
  assert.ok(annual.keywords.includes('经营情况'));
  assert.ok(annual.keywords.includes('年度回款'));
  assert.ok(annual.keywords.includes('风险'));
  assert.ok(!annual.keywords.includes('年度节奏'));
  assert.ok(!annual.keywords.includes('已完成 53.8%'));
  assert.ok(!annual.keywords.includes('剩余 46.2%'));
  assert.ok(!annual.keywords.includes('下半年月均需完成 447 万'));
  assert.ok(!annual.keywords.includes('节奏偏差 +3.8%'));
  assert.ok(!annual.keywords.includes('月均仍需完成'));
  assert.ok(!month.keywords.includes('渠道目标完成结构'));
  assert.ok(!annual.keywords.includes('渠道目标完成结构'));
  assert.ok(!annual.keywords.includes('本月回款结构'));
  assert.ok(!annual.keywords.includes('渠道完成情况'));
  assert.ok(!annual.keywords.includes('年度贡献'));
  assert.ok(!annual.keywords.includes('本年目标完成情况'));
  assert.ok(!annual.keywords.includes('年度风险预测'));
});

test('uses fixed monthly overview title in operating overview search keywords', () => {
  const cards = getFilteredKpiCards({ dim: 'month', dateRange: ['2026-06-01', '2026-06-30'] });
  const month = byKey(cards, 'month');

  assert.ok(month.keywords.includes('本月回款总览'));
  assert.ok(!month.keywords.includes('2026年7月经营进度'));
  assert.ok(!month.keywords.includes('2026年6月经营进度'));
});

test('uses Beijing D-1 as the default range end and rolls month and year starts back', () => {
  assert.deepEqual(
    resolveDefaultFilterRange(new Date('2026-07-16T16:00:00.000Z')),
    ['2026-07-01', '2026-07-16'],
  );
  assert.deepEqual(
    resolveDefaultFilterRange(new Date('2026-07-31T16:00:00.000Z')),
    ['2026-07-01', '2026-07-31'],
  );
  assert.deepEqual(
    resolveDefaultFilterRange(new Date('2026-12-31T16:00:00.000Z')),
    ['2026-12-01', '2026-12-31'],
  );
  assert.deepEqual(DEFAULT_FILTER_RANGE, resolveDefaultFilterRange(new Date()));
});

test('keeps snapshot facts and targets unchanged for an in-month D-1 range', () => {
  const fullMonth = getFilteredKpiCards({ dim: 'month', dateRange: ['2026-06-01', '2026-06-30'] });
  const monthToDate = getFilteredKpiCards({ dim: 'month', dateRange: ['2026-06-01', '2026-06-22'] });

  for (const key of ['month', 'year', 'cost', 'renewal']) {
    assert.deepEqual(byKey(monthToDate, key), byKey(fullMonth, key));
  }
});

test('changes KPI card values when the year-month-day granularity changes', () => {
  const monthCards = getFilteredKpiCards({ dim: 'month', dateRange: ['2026-06-01', '2026-06-30'] });
  const yearCards = getFilteredKpiCards({ dim: 'year', dateRange: ['2026-06-01', '2026-06-30'] });
  const dayCards = getFilteredKpiCards({ dim: 'day', dateRange: ['2026-06-01', '2026-06-30'] });

  assert.equal(byKey(yearCards, 'month').title, '年度回款');
  assert.equal(byKey(dayCards, 'month').title, '日度回款');
  assert.ok(byKey(yearCards, 'month').value > byKey(monthCards, 'month').value);
  assert.ok(byKey(dayCards, 'month').value < byKey(monthCards, 'month').value);
  assert.notEqual(byKey(yearCards, 'renewal').value, byKey(dayCards, 'renewal').value);
});

test('formats incomplete or empty calendar selections for card subtitles', () => {
  assert.equal(formatDateRangeLabel([]), `${DEFAULT_FILTER_RANGE[0]} 至 ${DEFAULT_FILTER_RANGE[1]}`);
  assert.equal(formatDateRangeLabel(['2026-06-08']), '2026-06-08');
});
