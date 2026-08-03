import assert from 'node:assert/strict';
import test from 'node:test';

import { buildCrmTargetRows } from './fxiaokeTargetMapping.js';

const departments = [
  { record_id: '1000', payload: { dept_id: '1000', parent_id: ['999999'] } },
  { record_id: '1005', payload: { dept_id: '1005', parent_id: ['1000'] } },
  { record_id: '1006', payload: { dept_id: '1006', parent_id: ['1001'] } },
];

const localDepartments = [
  { department_id: 1002, department_code: 'online-sales', channel_id: 1 },
  { department_id: 1004, department_code: 'south-sales', channel_id: 2 },
];

function goal(recordId, departmentId, overrides = {}) {
  return {
    record_id: recordId,
    payload: {
      life_status: 'normal',
      is_deleted: false,
      goal_type: '1',
      goal_rule_id: ['RULE-REVENUE'],
      check_object_id: [departmentId],
      fiscal_year: '2026',
      july_value: '70000',
      august_value: '80000',
      september_value: '90000',
      ...overrides,
    },
  };
}

test('CRM department goals map to dashboard sales organizations from the August cutover', () => {
  const result = buildCrmTargetRows({
    goalValues: [goal('G1', '1000')],
    departments,
    localDepartments,
    cutoverMonth: '2026-08',
  });

  assert.equal(result.goalRuleId, 'RULE-REVENUE');
  assert.deepEqual(result.rows.map(({ yearMonth, departmentId, amount }) => ({
    yearMonth, departmentId, amount,
  })), [
    { yearMonth: '2026-08', departmentId: 1002, amount: 80000 },
    { yearMonth: '2026-09', departmentId: 1002, amount: 90000 },
  ]);
});

test('parent target wins over child target to prevent double counting', () => {
  const result = buildCrmTargetRows({
    goalValues: [goal('G-parent', '1000'), goal('G-child', '1005')],
    departments,
    localDepartments,
    cutoverMonth: '2026-08',
  });

  assert.equal(result.rows.find((row) => row.yearMonth === '2026-08').amount, 80000);
  assert.equal(result.skipped.length, 2);
  assert.ok(result.skipped.every((item) => /父子重复/.test(item.reason)));
});

test('a blank parent month does not hide a child target for that month', () => {
  const result = buildCrmTargetRows({
    goalValues: [
      goal('G-parent', '1000', { august_value: null }),
      goal('G-child', '1005', { august_value: '25000' }),
    ],
    departments,
    localDepartments,
    cutoverMonth: '2026-08',
  });

  assert.equal(result.rows.find((row) => row.yearMonth === '2026-08').amount, 25000);
});

test('multiple target rules require an explicit revenue goal rule', () => {
  assert.throws(() => buildCrmTargetRows({
    goalValues: [
      goal('G1', '1000'),
      goal('G2', '1006', { goal_rule_id: ['RULE-ORDERS'] }),
    ],
    departments,
    localDepartments,
  }), (error) => error.code === 'CRM_TARGET_RULE_AMBIGUOUS');
});

test('an empty CRM target source produces no dashboard targets and no manual fallback', () => {
  const result = buildCrmTargetRows({
    goalValues: [],
    departments,
    localDepartments,
  });

  assert.equal(result.goalRuleId, null);
  assert.deepEqual(result.rows, []);
});
