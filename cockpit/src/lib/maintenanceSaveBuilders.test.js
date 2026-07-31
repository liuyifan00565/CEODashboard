import assert from 'node:assert/strict';
import test from 'node:test';

import {
  distributeAnnualTargetAcrossBlankMonths,
  buildTargetSaveRows,
  buildCostSaveRows,
  buildOrgSaveRows,
  buildDepartmentSaveRows,
  buildDeliverySaveData,
  buildChannelSaveRows,
  buildChannelGroupSaveRows,
} from './maintenanceSaveBuilders.js';

test('annual target preserves filled months and distributes the remainder exactly across blank months', () => {
  const result = distributeAnnualTargetAcrossBlankMonths({ m01: 100, m02: 50 }, 1000);
  assert.equal(result.m01, 100);
  assert.equal(result.m02, 50);
  assert.equal(result.m03, 85);
  assert.equal(result.m12, 85);
  assert.equal(Object.values(result).reduce((sum, value) => sum + value, 0), 1000);
});

test('annual target uses cent-level balancing and never reduces filled months', () => {
  const balanced = distributeAnnualTargetAcrossBlankMonths({ m01: 1 }, 2);
  assert.deepEqual(Object.values(balanced).slice(1, 3), [0.1, 0.09]);
  assert.equal(Math.round(Object.values(balanced).reduce((sum, value) => sum + value, 0) * 100), 200);

  const belowMinimum = distributeAnnualTargetAcrossBlankMonths({ m01: 100, m02: 50 }, 120);
  assert.equal(belowMinimum.m01, 100);
  assert.equal(belowMinimum.m02, 50);
  assert.equal(Object.values(belowMinimum).reduce((sum, value) => sum + value, 0), 150);
});

const TARGET_ROWS = [
  { id: 'summary-all', type: 'department', name: '所有部门', periods: {} },
  { id: 'summary-1002', type: 'department', name: '线上销售部', periods: {} },
  { id: 'user-2001', type: 'user', name: '王丽英', periods: { m03: { target: 100 } } },
  { id: 'user-2002', type: 'user', name: '李思雨', periods: { m03: { target: 50 } } },
];

test('buildTargetSaveRows: 只发已编辑组织格，过滤总计和 user 行，从 summary- 前缀解析 department_id', () => {
  const draft = { 'summary-1002|m03': 150, 'summary-all|m03': 999, 'user-2001|m03': 888 };
  const out = buildTargetSaveRows(TARGET_ROWS, draft, 2026);
  assert.equal(out.length, 1);
  assert.equal(out[0].department_id, '1002');
  assert.equal(out[0].department_name, '线上销售部');
  assert.equal(out[0].year_month, '2026-03');
  assert.equal(out[0].target_amount_wan, 150);
});

test('buildTargetSaveRows: draft 空时产 0 行', () => {
  assert.deepEqual(buildTargetSaveRows(TARGET_ROWS, {}, 2026), []);
  assert.deepEqual(buildTargetSaveRows(TARGET_ROWS, null, 2026), []);
});

test('buildTargetSaveRows: 月份补零（m10 -> 10）', () => {
  const out = buildTargetSaveRows(TARGET_ROWS, { 'summary-1002|m10': 7 }, 2026);
  assert.equal(out[0].year_month, '2026-10');
  assert.equal(out[0].target_amount_wan, 7);
});

test('buildTargetSaveRows: 非法月份键被丢弃', () => {
  const out = buildTargetSaveRows(TARGET_ROWS, { 'summary-1002|q1': 5, 'summary-1002|year': 9, 'summary-1002|m13': 9 }, 2026);
  assert.deepEqual(out, []);
});

test('buildTargetSaveRows: same department month can save target and actual amount together', () => {
  const draft = {
    'summary-1002|m03|target': 150,
    'summary-1002|m03|actual': 88.5,
  };
  const out = buildTargetSaveRows(TARGET_ROWS, draft, 2026);
  assert.equal(out.length, 1);
  assert.equal(out[0].department_id, '1002');
  assert.equal(out[0].year_month, '2026-03');
  assert.equal(out[0].target_amount_wan, 150);
  assert.equal(out[0].actual_amount_wan, 88.5);
});

test('buildTargetSaveRows: maps opening and order target/actual drafts without dropping fields', () => {
  const draft = {
    'summary-1002|m03|targetOpenings': 12,
    'summary-1002|m03|actualOpenings': 9,
    'summary-1002|m03|targetOrders': 20,
    'summary-1002|m03|actualOrders': 16,
  };
  assert.deepEqual(buildTargetSaveRows(TARGET_ROWS, draft, 2026), [{
    department_id: '1002',
    department_name: '线上销售部',
    year_month: '2026-03',
    target_opening_count: 12,
    actual_opening_count: 9,
    target_order_count: 20,
    order_count: 16,
  }]);
});

const COST_SNAPSHOT = {
  rows: [
    { id: 'summary-all', type: 'group', name: '全部渠道', periods: {} },
    { id: '3001', type: 'channel', name: '线上', periods: { m03: { operations: 50, labor: 20 } } },
    { id: '3002', type: 'channel', name: '华南线下', periods: { m03: { operations: 30, labor: 12 } } },
  ],
  laborRows: [
    { id: 'labor-sales', costType: 'sales', editable: false, periods: { m03: { cost: 32 } } },
    { id: 'labor-marketing', costType: 'marketing', editable: true, periods: { m03: { cost: 27 } } },
    { id: 'labor-delivery', costType: 'delivery', editable: true, periods: { m03: { cost: 18 } } },
  ],
};

test('buildCostSaveRows: 同一渠道月份合并运营成本和人力成本', () => {
  const draft = { '3001|m03|operations': 60, '3001|m03|labor': 25 };
  const { rows } = buildCostSaveRows(COST_SNAPSHOT, draft, 2026);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].channel_id, '3001');
  assert.equal(rows[0].channel_name, '线上');
  assert.equal(rows[0].year_month, '2026-03');
  assert.equal(rows[0].operations_amount_wan, 60);
  assert.equal(rows[0].labor_amount_wan, 25);
});

test('buildCostSaveRows: draft 空时无渠道成本行', () => {
  const { rows, laborRows } = buildCostSaveRows(COST_SNAPSHOT, {}, 2026);
  assert.deepEqual(rows, []);
  assert.deepEqual(laborRows, []);
});

test('buildCostSaveRows: independently maintained marketing and delivery labor are persisted while sales stays readonly', () => {
  const draft = {
    'labor-sales|m03|cost': 99,
    'labor-marketing|m03|cost': 30,
    'labor-delivery|m03|cost': 22,
  };
  const { rows, laborRows } = buildCostSaveRows(COST_SNAPSHOT, draft, 2026);
  assert.deepEqual(rows, []);
  assert.deepEqual(laborRows, [
    { cost_type: 'marketing', year_month: '2026-03', amount_wan: 30 },
    { cost_type: 'delivery', year_month: '2026-03', amount_wan: 22 },
  ]);
});

test('buildCostSaveRows: 新增渠道成本保留临时 channel_id 交给后端映射', () => {
  const snapshot = {
    ...COST_SNAPSHOT,
    rows: [
      ...COST_SNAPSHOT.rows,
      { id: 'new-channel-5', type: 'channel', name: '新增渠道 5', periods: { m03: { operations: 0, labor: 0, laborConfigured: false } } },
    ],
  };
  const { rows } = buildCostSaveRows(snapshot, { 'new-channel-5|m03|operations': 12 }, 2026);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].channel_id, 'new-channel-5');
  assert.equal(rows[0].channel_name, '新增渠道 5');
  assert.equal(rows[0].operations_amount_wan, 12);
  assert.equal(rows[0].labor_amount_wan, null);
});

test('buildCostSaveRows: editing operations preserves unconfigured labor as null', () => {
  const snapshot = {
    rows: [
      { id: '3003', type: 'channel', name: '华东线下', periods: { m07: { operations: 17.81, labor: 0, laborConfigured: false } } },
    ],
  };
  const { rows } = buildCostSaveRows(snapshot, { '3003|m07|operations': 18 }, 2026);
  assert.equal(rows[0].operations_amount_wan, 18);
  assert.equal(rows[0].labor_amount_wan, null);
});

test('buildCostSaveRows: 不再产出 refund 字段（退款冲减为只读事实）', () => {
  const snapshot = {
    rows: [
      { id: '3003', type: 'channel', name: '华东线下', periods: { m07: { operations: 17.81, labor: 0, laborConfigured: false, refund: 3, refundConfigured: false } } },
    ],
  };
  const { rows } = buildCostSaveRows(snapshot, { '3003|m07|operations': 18 }, 2026);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].operations_amount_wan, 18);
  assert.ok(!Object.hasOwn(rows[0], 'refund_amount_wan'));
});

test('buildCostSaveRows: 历史 refund draft 被忽略，不再生成成本行', () => {
  const snapshot = {
    rows: [
      { id: '3001', type: 'channel', name: 'online', periods: { m03: { operations: 50, labor: 20, refund: 3 } } },
    ],
  };
  const { rows } = buildCostSaveRows(snapshot, { '3001|m03|refund': 8 }, 2026);
  assert.equal(rows.length, 0);
});

const ORG_USERS = [
  { id: '2001', staffCode: 'S-2001', name: '王丽英', deptId: '1002', isSales: true, isDelivery: false, isSuccess: false, enabled: true },
  { id: '2002', staffCode: 'S-2002', name: '李思雨', deptId: '1003', isSales: false, isDelivery: true, isSuccess: true, enabled: true },
];

test('buildOrgSaveRows: 只发有编辑的人员，合并 draft 覆盖', () => {
  const draft = { '2001|isSales': false, '2002|deptId': '1004' };
  const out = buildOrgSaveRows(ORG_USERS, draft);
  out.sort((a, b) => a.staff_id.localeCompare(b.staff_id));
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { staff_id: '2001', is_sales: 0 });
  assert.deepEqual(out[1], { staff_id: '2002', department_id: '1004' });
});

test('buildOrgSaveRows: 已有人员只发送实际编辑的姓名、编码和角色', () => {
  const out = buildOrgSaveRows(ORG_USERS, {
    '2001|name': '王丽英（新）',
    '2001|staffCode': 'S-NEW',
    '2001|isDelivery': true,
    '2001|isSuccess': true,
  });
  assert.deepEqual(out, [{
    staff_id: '2001',
    staff_code: 'S-NEW',
    staff_name: '王丽英（新）',
    is_delivery: 1,
    is_success: 1,
  }]);
});

test('buildOrgSaveRows: 新增人员即使只有姓名 draft 也发送完整必填主数据', () => {
  const users = [{
    id: 'new-staff-1', staffCode: 'N-1', name: '新增人员', deptId: '1002',
    isSales: false, isDelivery: true, isSuccess: false, enabled: true,
  }];
  assert.deepEqual(buildOrgSaveRows(users, { 'new-staff-1|name': '新增人员' }), [{
    staff_id: 'new-staff-1',
    staff_code: 'N-1',
    staff_name: '新增人员',
    department_id: '1002',
    is_sales: 0,
    is_delivery: 1,
    is_success: 0,
    is_enabled: 1,
  }]);
});

test('buildOrgSaveRows: 空部门 id 转 null', () => {
  const out = buildOrgSaveRows(ORG_USERS, { '2001|deptId': '' });
  assert.equal(out.length, 1);
  assert.equal(out[0].department_id, null);
});

test('buildOrgSaveRows: draft 空时产 0 行', () => {
  assert.deepEqual(buildOrgSaveRows(ORG_USERS, {}), []);
});

test('buildDepartmentSaveRows: 只发送新增组织并保留临时父子关系', () => {
  const out = buildDepartmentSaveRows([
    { id: '1001', name: '总部', parentId: '', enabled: true },
    { id: 'new-dept-1', name: '新增组织 1', parentId: '1001', enabled: true },
    { id: 'new-dept-2', name: '新增组织 2', parentId: 'new-dept-1', enabled: false },
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].department_id, 'new-dept-1');
  assert.equal(out[0].parent_id, '1001');
  assert.equal(out[1].parent_id, 'new-dept-1');
  assert.equal(out[1].is_enabled, 0);
});

test('buildDepartmentSaveRows: existing department edits are explicitly included', () => {
  assert.deepEqual(buildDepartmentSaveRows([
    { id: '1001', code: 'HQ', name: '总部（新）', parentId: '', enabled: true },
    { id: '1002', code: 'SALE', name: '销售部', parentId: '1001', enabled: true },
  ], ['1001']), [{
    department_id: '1001',
    department_code: 'HQ',
    department_name: '总部（新）',
    parent_id: null,
    is_enabled: 1,
  }]);
});

test('buildDeliverySaveData: strips client-only fields and emits only real delivery table fields', () => {
  assert.deepEqual(buildDeliverySaveData([{
    deliveryId: 81,
    deliveryCode: ' DEL-81 ',
    deliveryDate: '2026-07-21',
    engineerId: 9,
    engineerName: '工程师甲',
    customerName: '客户甲',
    orderValueWan: '12.5',
    knowledgebaseConfig: 1,
    _clientId: 'local-order',
    deliveryStatus: '不存在于数据库的字段',
  }], [{
    deliveryTargetId: 701,
    yearMonth: '2026-07',
    engineerId: 9,
    engineerName: '工程师甲',
    targetOrders: '4.8',
    _clientId: 'local-target',
  }]), {
    orders: [{
      deliveryId: 81,
      deliveryCode: 'DEL-81',
      deliveryDate: '2026-07-21',
      engineerId: 9,
      engineerName: '工程师甲',
      customerName: '客户甲',
      orderValueWan: 12.5,
      knowledgebaseConfig: true,
    }],
    targets: [{
      deliveryTargetId: 701,
      yearMonth: '2026-07',
      engineerId: 9,
      engineerName: '工程师甲',
      targetOrders: 4,
    }],
  });
});

const SOURCES = [
  { code: '1001', name: '百度搜索', groupId: '3001', enabled: true, excluded: false },
  { code: '9001', name: '新增来源 1', groupId: '3001', enabled: true, excluded: false },
];

test('buildChannelSaveRows: 映射 sources + deletions 透传 + 过滤空 code', () => {
  const { rows, deletions } = buildChannelSaveRows(SOURCES, ['9999', '', null]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].source_code, '1001');
  assert.equal(rows[0].source_name, '百度搜索');
  assert.equal(rows[0].channel_id, '3001');
  assert.equal(rows[0].is_excluded, 0);
  assert.equal(rows[1].source_code, '9001'); // 新增来源保留
  assert.deepEqual(deletions, ['9999']);
});

test('buildChannelSaveRows: 空 groupId 转 null', () => {
  const { rows } = buildChannelSaveRows([{ code: 'c1', name: 'n', groupId: '', excluded: true }], []);
  assert.equal(rows[0].channel_id, null);
  assert.equal(rows[0].is_excluded, 1);
});

test('buildChannelSaveRows: 启用=false 会落为 is_excluded=1', () => {
  const { rows } = buildChannelSaveRows([{ code: 'c2', name: 'n', groupId: '3001', enabled: false, excluded: false }], []);
  assert.equal(rows[0].is_excluded, 1);
});

test('buildChannelGroupSaveRows: 只发送新增渠道大类', () => {
  const out = buildChannelGroupSaveRows([
    { id: '3001', name: '线上', parentId: '', enabled: true },
    { id: 'new-channel-1', name: '新增大类 1', parentId: '3001', enabled: true },
  ]);
  assert.deepEqual(out, [{
    channel_id: 'new-channel-1',
    channel_name: '新增大类 1',
    parent_id: '3001',
    is_enabled: 1,
  }]);
});
