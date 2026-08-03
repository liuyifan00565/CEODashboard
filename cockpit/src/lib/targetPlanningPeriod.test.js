import assert from 'node:assert/strict';
import test from 'node:test';

import { buildTargetPlanningColumns, describeFuturePlanningWindow } from './targetPlanningPeriod.js';

const MONTHS = Array.from({ length: 12 }, (_, index) => ({
  key: `m${String(index + 1).padStart(2, '0')}`,
  label: `${index + 1}月`,
  month: index + 1,
}));

test('current reporting year separates happened, current and future planning months', () => {
  const columns = buildTargetPlanningColumns(MONTHS, {
    selectedYear: 2026,
    reportingDate: '2026-07-19',
  });

  assert.deepEqual(columns.map((column) => column.targetPhase), [
    'happened', 'happened', 'happened', 'happened', 'happened', 'happened',
    'current', 'future', 'future', 'future', 'future', 'future',
  ]);
  assert.deepEqual(columns.map((column) => column.targetCrmOwned), [
    false, false, false, false, false, false, false,
    true, true, true, true, true,
  ]);
  assert.equal(describeFuturePlanningWindow(columns, 2026), '2026年8月—12月');
});

test('future year treats all months as future expectations and historical year has none', () => {
  const future = buildTargetPlanningColumns(MONTHS, {
    selectedYear: 2027,
    reportingDate: '2026-07-19',
  });
  const history = buildTargetPlanningColumns(MONTHS, {
    selectedYear: 2025,
    reportingDate: '2026-07-19',
  });

  assert.equal(future.every((column) => column.targetPhase === 'future'), true);
  assert.equal(future.every((column) => column.targetCrmOwned), true);
  assert.equal(describeFuturePlanningWindow(future, 2027), '2027年全年');
  assert.equal(history.every((column) => column.targetPhase === 'happened'), true);
  assert.equal(history.every((column) => !column.targetCrmOwned), true);
  assert.equal(describeFuturePlanningWindow(history, 2025), '暂无未来月份');
});

test('future-only quarter and full-year summaries inherit the expectation phase', () => {
  const columns = [
    { key: 'year', label: '全年' },
    { key: 'q3', label: '第三季度' },
    ...MONTHS,
    { key: 'q4', label: '第四季度' },
  ];
  const currentYear = buildTargetPlanningColumns(columns, {
    selectedYear: 2026,
    reportingDate: '2026-07-19',
  });
  const futureYear = buildTargetPlanningColumns(columns, {
    selectedYear: 2027,
    reportingDate: '2026-07-19',
  });

  assert.equal(currentYear.find((column) => column.key === 'q3').targetPhase, 'summary');
  assert.equal(currentYear.find((column) => column.key === 'q4').targetPhase, 'future');
  assert.equal(currentYear.find((column) => column.key === 'year').targetPhase, 'summary');
  assert.equal(currentYear.find((column) => column.key === 'year').targetCrmOwned, true);
  assert.equal(futureYear.find((column) => column.key === 'year').targetPhase, 'future');
});

test('month-start and year-start reporting dates keep phases on the server D-1 calendar', () => {
  const augustFirst = buildTargetPlanningColumns(MONTHS, {
    selectedYear: 2026,
    reportingDate: '2026-07-31',
  });
  const januaryFirst = buildTargetPlanningColumns(MONTHS, {
    selectedYear: 2025,
    reportingDate: '2025-12-31',
  });

  assert.equal(augustFirst[6].targetPhase, 'current');
  assert.equal(augustFirst[7].targetPhase, 'future');
  assert.equal(describeFuturePlanningWindow(augustFirst, 2026), '2026年8月—12月');
  assert.equal(januaryFirst[11].targetPhase, 'current');
  assert.equal(describeFuturePlanningWindow(januaryFirst, 2025), '暂无未来月份');
});
