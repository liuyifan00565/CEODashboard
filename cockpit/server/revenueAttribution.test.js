import assert from 'node:assert/strict';
import test from 'node:test';

import { assignPendingRevenue, listPendingRevenue } from './revenueAttribution.js';

function makeConnection({ departments = [], staff = [], onExecute } = {}) {
  const executed = [];
  return {
    executed,
    async execute(sql, params = []) {
      executed.push({ sql, params });
      if (/FROM dim_department/.test(sql)) return [departments];
      if (/FROM dim_staff/.test(sql)) return [staff];
      if (/UPDATE fact_revenue_(order|daily)/.test(sql)) {
        return [onExecute ? onExecute(sql, params) : { affectedRows: 1 }];
      }
      return [[]];
    },
    async beginTransaction() { executed.push({ sql: 'BEGIN' }); },
    async commit() { executed.push({ sql: 'COMMIT' }); },
    async rollback() { executed.push({ sql: 'ROLLBACK' }); },
  };
}

const DEPARTMENTS = [{ department_id: 1002 }, { department_id: 1003 }];
const STAFF = [{ staff_id: 2001, department_id: 1002 }];

test('归个人：自动带出人员部门并写入显式归属', async () => {
  const connection = makeConnection({ departments: DEPARTMENTS, staff: STAFF });
  const result = await assignPendingRevenue(connection, [
    { sourceKind: 'daily', sourceId: '11', ownershipLevel: 'personal', staffId: '2001', note: '领导转介绍' },
  ]);
  assert.deepEqual(result, { updated: 1, requested: 1 });
  const update = connection.executed.find((entry) => /UPDATE fact_revenue_daily/.test(entry.sql));
  assert.ok(update, '应更新日报事实表');
  assert.deepEqual(update.params, ['personal', '1002', '2001', '领导转介绍', '11']);
  // 只允许改仍处于待归属状态的行。
  assert.match(update.sql, /ownership_level = 'pending' OR ownership_level IS NULL/);
  assert.ok(connection.executed.some((entry) => entry.sql === 'COMMIT'));
});

test('部门公共：必须选有效部门；公司公共：清空部门与人员', async () => {
  const connection = makeConnection({ departments: DEPARTMENTS, staff: STAFF });
  await assignPendingRevenue(connection, [
    { sourceKind: 'order', sourceId: '7', ownershipLevel: 'dept_public', departmentId: '1003' },
    { sourceKind: 'daily', sourceId: '8', ownershipLevel: 'company_public', departmentId: '1002', staffId: '2001' },
  ]);
  const updates = connection.executed.filter((entry) => /UPDATE fact_revenue_/.test(entry.sql));
  assert.deepEqual(updates[0].params, ['dept_public', '1003', null, null, '7']);
  // company_public 无视传入的部门/人员，强制归公司层面。
  assert.deepEqual(updates[1].params, ['company_public', null, null, null, '8']);
});

test('非法输入被拒绝且不写库', async () => {
  const connection = makeConnection({ departments: DEPARTMENTS, staff: STAFF });
  await assert.rejects(
    () => assignPendingRevenue(connection, [{ sourceKind: 'order', sourceId: '7', ownershipLevel: 'personal' }]),
    /归个人时必须选择有效人员/,
  );
  await assert.rejects(
    () => assignPendingRevenue(connection, [{ sourceKind: 'order', sourceId: '7', ownershipLevel: 'dept_public', departmentId: '9999' }]),
    /部门公共时必须选择有效部门/,
  );
  await assert.rejects(
    () => assignPendingRevenue(connection, [{ sourceKind: 'order', sourceId: '7', ownershipLevel: 'pending' }]),
    /归属类型必须是/,
  );
  await assert.rejects(
    () => assignPendingRevenue(connection, [{ sourceKind: 'weird', sourceId: '7', ownershipLevel: 'personal', staffId: '2001' }]),
    /来源类型非法/,
  );
  await assert.rejects(() => assignPendingRevenue(connection, []), /没有需要标注的记录/);
  assert.ok(!connection.executed.some((entry) => /UPDATE fact_revenue_/.test(entry.sql)));
});

test('任一笔失败整批回滚', async () => {
  let calls = 0;
  const connection = makeConnection({
    departments: DEPARTMENTS,
    staff: STAFF,
    onExecute: () => {
      calls += 1;
      if (calls === 2) throw new Error('写入失败');
      return { affectedRows: 1 };
    },
  });
  await assert.rejects(() => assignPendingRevenue(connection, [
    { sourceKind: 'daily', sourceId: '1', ownershipLevel: 'company_public' },
    { sourceKind: 'daily', sourceId: '2', ownershipLevel: 'company_public' },
  ]), /写入失败/);
  assert.ok(connection.executed.some((entry) => entry.sql === 'ROLLBACK'));
  assert.ok(!connection.executed.some((entry) => entry.sql === 'COMMIT'));
});

test('待归属明细列表只取 pending 且带部门/人员选项', async () => {
  const executed = [];
  const connection = {
    async execute(sql, params = []) {
      executed.push({ sql, params });
      if (/FROM v_revenue_gross_canonical/.test(sql)) {
        return [[{
          source_kind: 'daily', source_id: 11, stat_date: '2026-07-03', order_type: 'new',
          recovered_amount_yuan: 52000, customer_name: null, order_no: null, order_remark: null, attribution_note: null,
        }]];
      }
      if (/FROM dim_staff/.test(sql)) return [[{ staff_id: 2001, staff_name: '王丽英', department_id: 1002, department_name: '线上销售部' }]];
      if (/FROM dim_department/.test(sql)) return [[{ department_id: 1002, department_name: '线上销售部' }]];
      return [[]];
    },
  };
  const data = await listPendingRevenue(connection, '2026');
  assert.equal(data.items.length, 1);
  assert.deepEqual(data.items[0], {
    sourceKind: 'daily', sourceId: '11', statDate: '2026-07-03', amountYuan: 52000,
    orderType: 'new', customerName: '', orderNo: '', remark: '', attributionNote: '',
  });
  assert.deepEqual(data.departments, [{ id: '1002', name: '线上销售部' }]);
  assert.deepEqual(data.staff, [{ id: '2001', name: '王丽英', departmentId: '1002', departmentName: '线上销售部' }]);
  const listSql = executed.find((entry) => /FROM v_revenue_gross_canonical/.test(entry.sql));
  // 显式 COLLATE：视图字面量（general_ci）与表列（0900_ai_ci）混合，比较处必须统一排序规则。
  assert.match(listSql.sql, /ownership_level COLLATE utf8mb4_0900_ai_ci = 'pending'/);
  assert.match(listSql.sql, /source_kind COLLATE utf8mb4_0900_ai_ci IN \('order', 'daily'\)/);
  assert.deepEqual(listSql.params, ['2026-01-01', '2027-01-01']);
});
