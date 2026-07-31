import test from 'node:test';
import assert from 'node:assert/strict';

import * as clearSchema from './adminDataClearSchema.js';

import {
  ADMIN_DATA_CLEAR_CONFIRMATION,
  ADMIN_DATA_CLEAR_GROUPS,
  AdminDataClearScopeError,
  applyAdminDataClearDate,
  buildAdminDataClearCalendarDays,
  normalizeAdminDataClearScope,
  shiftAdminDataClearMonth,
} from './adminDataClearSchema.js';

test('normalizes an inclusive Beijing range and touched months', () => {
  const scope = normalizeAdminDataClearScope({
    startDate: '2026-06-28',
    endDate: '2026-07-03',
    groupKeys: ['revenue', 'target'],
  });
  assert.deepEqual(scope.months, ['2026-06', '2026-07']);
  assert.equal(scope.endExclusive, '2026-07-04');
  assert.equal(scope.startEpoch, 1782576000);
  assert.equal(scope.endExclusiveEpoch, 1783094400);
  assert.deepEqual(scope.groupKeys, ['revenue', 'target']);
});

test('rejects missing, impossible, reversed, duplicate, and unknown scope values', () => {
  for (const input of [
    { startDate: '', endDate: '2026-07-01', groupKeys: ['revenue'] },
    { startDate: '2026-02-30', endDate: '2026-03-01', groupKeys: ['revenue'] },
    { startDate: '2026-07-02', endDate: '2026-07-01', groupKeys: ['revenue'] },
    { startDate: '2026-07-01', endDate: '2026-07-02', groupKeys: [] },
    { startDate: '2026-07-01', endDate: '2026-07-02', groupKeys: ['revenue', 'revenue'] },
    { startDate: '2026-07-01', endDate: '2026-07-02', groupKeys: ['unknown'] },
    { startDate: '2026-07-01', endDate: '2026-07-02', groupKeys: ['compute'] },
  ]) assert.throws(() => normalizeAdminDataClearScope(input));
});

test('rejects sparse business group arrays', () => {
  const groupKeys = [];
  groupKeys.length = 1;
  assert.throws(() => normalizeAdminDataClearScope({
    startDate: '2026-07-01',
    endDate: '2026-07-02',
    groupKeys,
  }), (error) => error instanceof AdminDataClearScopeError && error.code === 'INVALID_CLEAR_GROUPS');
});

test('publishes only the seven business-owned groups and confirmation phrase', () => {
  assert.equal(ADMIN_DATA_CLEAR_CONFIRMATION, '清除所选业务数据');
  // 开户不再是业务清理组：手工开户下线后该表只剩平台同步行，归入外部积分事实数据一并保留。
  assert.deepEqual(ADMIN_DATA_CLEAR_GROUPS.map((group) => group.key), [
    'revenue', 'target', 'cost', 'versionSales',
    'renewal', 'delivery', 'presaleTrial',
  ]);
  assert.equal(ADMIN_DATA_CLEAR_GROUPS.some((group) => group.key === 'opening'), false);
  assert.equal(ADMIN_DATA_CLEAR_GROUPS.find((group) => group.key === 'target')?.label, '业务目标（不含积分）');
  assert.equal(ADMIN_DATA_CLEAR_GROUPS.some((group) => group.key === 'compute'), false);
});

test('calendar helpers create a 42-day grid and select a continuous range', () => {
  const days = buildAdminDataClearCalendarDays('2026-07');
  assert.equal(days.length, 42);
  assert.equal(days.filter((day) => day.inMonth).length, 31);
  assert.deepEqual(applyAdminDataClearDate({ startDate: '', endDate: '' }, '2026-07-10'), {
    startDate: '2026-07-10', endDate: '',
  });
  assert.deepEqual(applyAdminDataClearDate({ startDate: '2026-07-10', endDate: '' }, '2026-07-15'), {
    startDate: '2026-07-10', endDate: '2026-07-15',
  });
  assert.deepEqual(applyAdminDataClearDate({ startDate: '2026-07-10', endDate: '' }, '2026-07-05'), {
    startDate: '2026-07-05', endDate: '',
  });
  assert.equal(shiftAdminDataClearMonth('2026-01', -1), '2025-12');
});

test('rejects out-of-range calendar months with the scope error contract', () => {
  for (const monthKey of ['2026-00', '2026-13']) {
    assert.throws(
      () => shiftAdminDataClearMonth(monthKey, 0),
      (error) => error instanceof AdminDataClearScopeError && error.code === 'INVALID_CLEAR_MONTH',
    );
  }
});

test('accepts only a complete self-consistent clear preview for the current scope', () => {
  const range = { startDate: '2026-06-29', endDate: '2026-07-02' };
  const selectedKeys = ['revenue', 'target'];
  const preview = {
    scope: { ...range, groupKeys: selectedKeys },
    months: ['2026-06', '2026-07'],
    groups: [
      { key: 'revenue', rows: 4 },
      { key: 'target', rows: 9 },
    ],
    totalRows: 13,
    previewToken: 'a'.repeat(64),
  };

  assert.equal(clearSchema.isAdminDataClearPreviewComplete?.(preview, range, selectedKeys), true);
});

test('rejects missing, duplicated, invalid, or inconsistent clear preview statistics', () => {
  const range = { startDate: '2026-06-29', endDate: '2026-07-02' };
  const selectedKeys = ['revenue', 'target'];
  const complete = {
    scope: { ...range, groupKeys: selectedKeys },
    months: ['2026-06', '2026-07'],
    groups: [
      { key: 'revenue', rows: 4 },
      { key: 'target', rows: 9 },
    ],
    totalRows: 13,
    previewToken: 'a'.repeat(64),
  };
  const malformed = [
    { ...complete, scope: { ...complete.scope, endDate: '2026-07-03' } },
    { ...complete, months: ['2026-06'] },
    { ...complete, groups: [{ key: 'revenue', rows: 4 }] },
    { ...complete, groups: [{ key: 'revenue', rows: 4 }, { key: 'revenue', rows: 9 }] },
    { ...complete, groups: [{ key: 'revenue', rows: -1 }, { key: 'target', rows: 9 }] },
    { ...complete, groups: [{ key: 'revenue', rows: 4.5 }, { key: 'target', rows: 9 }] },
    { ...complete, totalRows: 12 },
    { ...complete, previewToken: '' },
    { ...complete, previewToken: 'invalid' },
  ];

  for (const preview of malformed) {
    assert.equal(clearSchema.isAdminDataClearPreviewComplete?.(preview, range, selectedKeys), false);
  }
});
