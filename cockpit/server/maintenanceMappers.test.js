import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildTargetSnapshot,
  buildCostSnapshot,
  buildOrgSnapshot,
  buildChannelSnapshot,
  buildDeliverySnapshot,
} from './maintenanceMappers.js';

const DEPARTMENTS = [
  { department_id: 1001, department_name: '总部', parent_id: null, is_enabled: 1 },
  { department_id: 1002, department_name: '线上销售部', parent_id: 1001, is_enabled: 1 },
  { department_id: 1003, department_name: '华南战区', parent_id: 1002, is_enabled: 1 },
];

const STAFF = [
  { staff_id: 2001, staff_name: '王丽英', department_id: 1002, is_sales: 1, is_enabled: 1, external_bi_user_id: 'wl_1' },
  { staff_id: 2002, staff_name: '李思雨', department_id: 1003, is_sales: 1, is_enabled: 1, external_bi_user_id: 'wl_2' },
  { staff_id: 2098, staff_name: '停用销售', department_id: 1002, is_sales: 1, is_enabled: 0, external_bi_user_id: 'wl_stop' },
  { staff_id: 2099, staff_name: '旧账号', department_id: 1002, is_sales: 0, is_enabled: 0, external_bi_user_id: 'wl_x' },
];

test('buildTargetSnapshot keeps department rows and rolls up staff actuals', () => {
  const targets = [
    { year_month: '2026-01', department_id: 1002, staff_id: null, target_amount_yuan: 1000000, target_opening_count: 10, target_order_count: 20 },
    { year_month: '2026-01', staff_id: 2098, target_amount_yuan: 9990000 },
  ];
  const revenue = [{ ym: '2026-01', staff_id: 2001, amt: 800000, deals: 3, openings: 7 }];
  const { rows, orgTree } = buildTargetSnapshot({ departments: DEPARTMENTS, staff: STAFF, targets, revenue });

  const dept = rows.find((r) => r.id === 'summary-1002');
  assert.equal(dept.type, 'department');
  assert.equal(dept.name, '线上销售部');
  assert.equal(dept.periods.m01.target, 100);
  assert.equal(dept.periods.m01.actual, 80);
  assert.equal(dept.periods.m01.targetOpenings, 10);
  assert.equal(dept.periods.m01.actualOpenings, 7);
  assert.equal(dept.periods.m01.targetOrders, 20);
  assert.equal(dept.periods.m01.actualOrders, 3);
  assert.equal(dept.periods.m01.pct, 80);
  assert.equal(dept.periods.m01.status, 'warning');

  const all = rows.find((r) => r.id === 'summary-all');
  assert.equal(all.type, 'department');
  assert.equal(all.periods.m01.target, 100);
  assert.equal(all.periods.q1.targetOpenings, 10);
  assert.equal(all.periods.year.actualOrders, 3);
  assert.ok(!rows.some((r) => String(r.id).startsWith('user-')));
  assert.ok(!rows.some((r) => r.id === 'user-2099'));
  assert.ok(!rows.some((r) => r.id === 'user-2098'));
  assert.ok(orgTree.userCount >= 1);
});

test('buildTargetSnapshot keeps parent and child target cells independent while the all summary avoids double counting', () => {
  const targets = [
    { year_month: '2026-01', department_id: 1001, staff_id: null, target_amount_yuan: 3000000 },
    { year_month: '2026-01', department_id: 1002, staff_id: null, target_amount_yuan: 2000000 },
    { year_month: '2026-01', department_id: 1003, staff_id: null, target_amount_yuan: 1000000 },
    { year_month: '2026-02', department_id: 1003, staff_id: null, target_amount_yuan: 1200000 },
  ];

  const { rows } = buildTargetSnapshot({ departments: DEPARTMENTS, staff: STAFF, targets, revenue: [] });

  assert.equal(rows.find((row) => row.id === 'summary-1001').periods.m01.target, 300);
  assert.equal(rows.find((row) => row.id === 'summary-1002').periods.m01.target, 200);
  assert.equal(rows.find((row) => row.id === 'summary-1003').periods.m01.target, 100);
  assert.equal(rows.find((row) => row.id === 'summary-1001').periods.m02.target, 0);
  assert.equal(rows.find((row) => row.id === 'summary-all').periods.m01.target, 300);
  assert.equal(rows.find((row) => row.id === 'summary-all').periods.m02.target, 120);
});

test('buildTargetSnapshot keeps protected empty departments visible with zero totals', () => {
  const departments = [
    { department_id: 3001, department_name: '线上营销部', parent_id: null, is_enabled: 1 },
    { department_id: 3002, department_name: '线下营销部', parent_id: null, is_enabled: 1 },
  ];
  const { rows, orgTree } = buildTargetSnapshot({ departments, staff: [], targets: [], revenue: [] });

  assert.deepEqual(rows.map((row) => row.id), ['summary-all', 'summary-3001', 'summary-3002']);
  for (const row of rows) {
    assert.equal(row.periods.m01.target, 0);
    assert.equal(row.periods.m01.actual, 0);
    assert.equal(row.periods.year.status, 'unset');
  }
  assert.equal(orgTree.id, 'all');
  assert.deepEqual(orgTree.children.map((node) => node.name), ['线上营销部', '线下营销部']);
});

test('buildTargetSnapshot trusts canonical organization-level override rows', () => {
  const targets = [
    { year_month: '2026-01', department_id: 1002, staff_id: null, target_amount_yuan: 3000000 },
    { year_month: '2026-01', staff_id: 2001, target_amount_yuan: 1000000 },
    { year_month: '2026-01', staff_id: 2002, target_amount_yuan: 2000000 },
  ];
  const revenue = [
    { ym: '2026-01', source_kind: 'monthly_override', department_id: 1002, staff_id: null, amt: 2500000 },
  ];
  const { rows } = buildTargetSnapshot({ departments: DEPARTMENTS, staff: STAFF, targets, revenue });

  const online = rows.find((r) => r.id === 'summary-1002');
  assert.equal(online.periods.m01.target, 300);
  assert.equal(online.periods.m01.actual, 250);

  const all = rows.find((r) => r.id === 'summary-all');
  assert.equal(all.periods.m01.target, 300);
  assert.equal(all.periods.m01.actual, 250);
});

test('buildTargetSnapshot includes unassigned recovery only in the all-organization summary', () => {
  const revenue = [
    { ym: '2026-01', staff_id: 2001, amt: 800000 },
    { ym: '2026-01', department_id: null, staff_id: null, amt: 500000 },
  ];
  const { rows } = buildTargetSnapshot({ departments: DEPARTMENTS, staff: STAFF, revenue });

  const online = rows.find((r) => r.id === 'summary-1002');
  const all = rows.find((r) => r.id === 'summary-all');
  assert.equal(online.periods.m01.actual, 80);
  assert.equal(all.periods.m01.actual, 130);
  assert.ok(!rows.some((r) => r.name === '未分配'));
});

test('buildTargetSnapshot exposes a readonly 待归属 row so unassigned recovery stays visible', () => {
  const revenue = [
    { ym: '2026-01', staff_id: 2001, amt: 800000 },
    { ym: '2026-01', department_id: null, staff_id: null, amt: 500000, deals: 2, openings: 1 },
  ];
  const { rows } = buildTargetSnapshot({ departments: DEPARTMENTS, staff: STAFF, revenue });

  const unassigned = rows.find((r) => r.id === 'summary-unassigned');
  assert.ok(unassigned, '有待归属回款时必须单独成行，不能静默藏进合计');
  assert.equal(unassigned.type, 'department');
  assert.equal(unassigned.name, '待归属');
  assert.equal(unassigned.periods.m01.actual, 50);
  assert.equal(unassigned.periods.m01.actualOrders, 2);
  assert.equal(unassigned.periods.m01.actualOpenings, 1);
  assert.equal(unassigned.periods.m01.target, 0);
  // 待归属行紧随所有组织合计行，方便对照差额。
  assert.equal(rows.findIndex((r) => r.id === 'summary-unassigned'), rows.findIndex((r) => r.id === 'summary-all') + 1);

  // 没有待归属数据时不渲染该行（见 keeps protected empty departments visible 用例的行清单断言）。
  const clean = buildTargetSnapshot({ departments: DEPARTMENTS, staff: STAFF, revenue: [{ ym: '2026-01', staff_id: 2001, amt: 800000 }] });
  assert.ok(!clean.rows.some((r) => r.id === 'summary-unassigned'));
});

test('buildTargetSnapshot separates company_public revenue from 待归属 and adds both to the all summary', () => {
  const revenue = [
    { ym: '2026-01', staff_id: 2001, amt: 800000 },
    { ym: '2026-01', department_id: null, staff_id: null, ownership_level: 'company_public', amt: 300000 },
    { ym: '2026-01', department_id: null, staff_id: null, ownership_level: 'pending', amt: 500000 },
  ];
  const { rows } = buildTargetSnapshot({ departments: DEPARTMENTS, staff: STAFF, revenue });

  const companyPublic = rows.find((r) => r.id === 'summary-company-public');
  const unassigned = rows.find((r) => r.id === 'summary-unassigned');
  const all = rows.find((r) => r.id === 'summary-all');
  assert.ok(companyPublic, '公司公共回款必须单独成行');
  assert.equal(companyPublic.name, '公司公共');
  assert.equal(companyPublic.periods.m01.actual, 30);
  assert.equal(unassigned.periods.m01.actual, 50, '公司公共不再混进待归属');
  // 公司实际 = 部门 80 + 公司公共 30 + 待归属 50。
  assert.equal(all.periods.m01.actual, 160);
  // 没有公司公共数据时不渲染该行。
  const clean = buildTargetSnapshot({ departments: DEPARTMENTS, staff: STAFF, revenue: [{ ym: '2026-01', staff_id: 2001, amt: 800000 }] });
  assert.ok(!clean.rows.some((r) => r.id === 'summary-company-public'));
});

test('buildTargetSnapshot keeps disabled staff revenue in its historical department total', () => {
  const revenue = [{
    ym: '2026-01',
    source_kind: 'order',
    department_id: 1002,
    staff_id: 2098,
    amt: 1000000,
  }];
  const { rows } = buildTargetSnapshot({ departments: DEPARTMENTS, staff: STAFF, revenue });

  assert.equal(rows.find((row) => row.id === 'summary-1002').periods.m01.actual, 100);
  assert.equal(rows.find((row) => row.id === 'summary-all').periods.m01.actual, 100);
});

test('buildTargetSnapshot keeps an active employee fact in its historical department after a transfer', () => {
  const departments = [
    { department_id: 1001, department_name: '总部', parent_id: null, is_enabled: 1 },
    { department_id: 1002, department_name: '当前部门', parent_id: 1001, is_enabled: 1 },
    { department_id: 1003, department_name: '历史部门', parent_id: 1001, is_enabled: 1 },
  ];
  const staff = [{ staff_id: 2001, staff_name: '已调岗人员', department_id: 1002, is_sales: 1, is_enabled: 1 }];
  const revenue = [{
    ym: '2026-01',
    source_kind: 'order_fact',
    department_id: 1003,
    staff_id: 2001,
    amt: 1000000,
    deals: 1,
  }];

  const { rows } = buildTargetSnapshot({ departments, staff, revenue });
  assert.equal(rows.find((row) => row.id === 'summary-1002').periods.m01.actual, 0);
  assert.equal(rows.find((row) => row.id === 'summary-1003').periods.m01.actual, 100);
  assert.equal(rows.find((row) => row.id === 'summary-1003').periods.m01.actualOrders, 1);
});

test('buildTargetSnapshot: target 0 means unset', () => {
  const { rows } = buildTargetSnapshot({ departments: DEPARTMENTS, staff: STAFF, targets: [], revenue: [] });
  const dept = rows.find((r) => r.id === 'summary-1002');
  assert.equal(dept.periods.m02.target, 0);
  assert.equal(dept.periods.m02.status, 'unset');
});

test('buildTargetSnapshot: 120% and above becomes good', () => {
  const targets = [
    { year_month: '2026-01', department_id: 1002, staff_id: null, target_amount_yuan: 1000000 },
    { year_month: '2026-02', department_id: 1002, staff_id: null, target_amount_yuan: 1000000 },
  ];
  const revenue = [
    { ym: '2026-01', staff_id: 2001, amt: 1100000, deals: 3 },
    { ym: '2026-02', staff_id: 2001, amt: 1200000, deals: 4 },
  ];
  const { rows } = buildTargetSnapshot({ departments: DEPARTMENTS, staff: STAFF, targets, revenue });
  const dept = rows.find((r) => r.id === 'summary-1002');

  assert.equal(dept.periods.m01.pct, 110);
  assert.equal(dept.periods.m01.status, 'warning');
  assert.equal(dept.periods.m02.pct, 120);
  assert.equal(dept.periods.m02.status, 'good');
});

test('buildCostSnapshot builds channel costs plus derived sales and independent marketing labor', () => {
  const channels = [
    { channel_id: 3001, channel_name: '线上', parent_id: null, is_enabled: 1 },
    { channel_id: 3002, channel_name: '华南线下', parent_id: null, is_enabled: 1 },
    { channel_id: 3003, channel_name: '华东线下', parent_id: null, is_enabled: 1 },
  ];
  const costs = [
    { year_month: '2026-01', channel_id: 3001, operations_amount_yuan: 500000, labor_amount_yuan: 200000, refund_amount_yuan: 120000 },
    { year_month: '2026-01', channel_id: 3002, operations_amount_yuan: 180000, labor_amount_yuan: 80000, refund_amount_yuan: 10000 },
    { year_month: '2026-01', channel_id: 3003, operations_amount_yuan: 220000, labor_amount_yuan: 120000, refund_amount_yuan: 20000 },
  ];
  const revenue = [
    { ym: '2026-01', channel_id: 3001, amt: 1050000, deals: 5 },
    { ym: '2026-01', channel_id: 3002, amt: 300000, deals: 2 },
    { ym: '2026-01', channel_id: 3003, amt: 400000, deals: 3 },
  ];
  const labor = [
    { year_month: '2026-01', cost_type: 'sales', amount_yuan: 540000 },
    { year_month: '2026-01', cost_type: 'marketing', amount_yuan: 270000 },
    { year_month: '2026-01', cost_type: 'delivery', amount_yuan: 310000 },
  ];
  const { channels: nav, rows, laborRows } = buildCostSnapshot({ channels, costs, revenue, labor });

  assert.equal(nav[0].id, 'all');
  assert.equal(nav[1].id, 'offline');
  assert.equal(nav[1].kind, '合计');
  assert.equal(nav.find((row) => row.id === '3002').parentId, 'offline');
  assert.equal(nav.find((row) => row.id === '3003').parentId, 'offline');

  const ch = rows.find((r) => r.id === '3001');
  assert.equal(ch.type, 'channel');
  assert.equal(ch.periods.m01.operations, 50);
  assert.equal(ch.periods.m01.labor, 20);
  assert.equal(ch.periods.m01.laborConfigured, true);
  assert.equal(ch.periods.m01.totalCost, 70);
  assert.equal(ch.periods.m01.actual, 105);
  assert.equal(ch.periods.m01.netRecovered, 93);
  assert.equal(ch.periods.m01.deals, 5);
  assert.equal(ch.periods.m01.refund, 12);
  // ROI 已移除，改为费比：70 ÷ (93 ÷ 1.06) = 79.8%。
  assert.equal(ch.periods.m01.roi, undefined);
  assert.equal(ch.periods.m01.costRatio, 79.8);

  const all = rows.find((r) => r.id === 'summary-all');
  assert.equal(all.type, 'group');
  assert.equal(all.periods.m01.operations, 90);
  assert.equal(all.periods.m01.labor, 40);
  assert.equal(all.periods.m01.totalCost, 130);
  assert.equal(all.periods.m01.refund, 15);

  const offline = rows.find((r) => r.id === 'offline');
  assert.equal(offline.type, 'group');
  assert.equal(offline.periods.m01.operations, 40);
  assert.equal(offline.periods.m01.labor, 20);
  assert.equal(offline.periods.m01.actual, 70);
  assert.equal(offline.periods.m01.deals, 5);

  const sales = laborRows.find((row) => row.costType === 'sales');
  const marketing = laborRows.find((row) => row.costType === 'marketing');
  const delivery = laborRows.find((row) => row.costType === 'delivery');
  assert.equal(sales.name, '销售部人力成本');
  assert.equal(sales.editable, false);
  assert.equal(sales.periods.m01.cost, 40);
  assert.equal(marketing.name, '市场部人力成本');
  assert.equal(marketing.editable, true);
  assert.equal(marketing.periods.m01.cost, 27);
  assert.equal(delivery.name, '交付部人力成本');
  assert.equal(delivery.editable, true);
  assert.equal(delivery.periods.m01.cost, 31);
});

test('buildCostSnapshot gives every channel an editable zero labor cost for an empty year', () => {
  const { rows } = buildCostSnapshot({
    channels: [{ channel_id: 3003, channel_name: '华东线下', parent_id: null, is_enabled: 1 }],
    costs: [],
    revenue: [],
  });
  const east = rows.find((row) => row.id === '3003');
  assert.equal(east.periods.m01.operations, 0);
  assert.equal(east.periods.m01.labor, 0);
  assert.equal(east.periods.m01.laborConfigured, false);
});

test('buildCostSnapshot switches from legacy sales labor only after every enabled channel is configured', () => {
  const channels = [
    { channel_id: 3001, channel_name: '线上', is_enabled: 1 },
    { channel_id: 3002, channel_name: '线下', is_enabled: 1 },
  ];
  const labor = [{ year_month: '2026-01', cost_type: 'sales', amount_yuan: 540000 }];
  const costs = [
    { year_month: '2026-01', channel_id: 3001, labor_amount_yuan: 200000 },
    { year_month: '2026-01', channel_id: 3002, labor_amount_yuan: 400000 },
  ];
  const { rows, laborRows } = buildCostSnapshot({ channels, costs, labor });
  assert.equal(rows.find((row) => row.id === 'summary-all').periods.m01.labor, 60);
  assert.equal(laborRows.find((row) => row.costType === 'sales').periods.m01.cost, 60);
});

test('buildCostSnapshot preserves refund-only months and unconfigured labor', () => {
  const { rows } = buildCostSnapshot({
    channels: [{ channel_id: 3003, channel_name: '华东线下', parent_id: null, is_enabled: 1 }],
    costs: [{
      year_month: '2026-01',
      channel_id: 3003,
      operations_amount_yuan: null,
      labor_amount_yuan: null,
      refund_amount_yuan: 120000,
    }, {
      year_month: '2026-01',
      channel_id: null,
      operations_amount_yuan: null,
      labor_amount_yuan: null,
      refund_amount_yuan: 50000,
    }],
    revenue: [
      { ym: '2026-01', channel_id: 3003, amt: 100000, deals: 1 },
      { ym: '2026-01', channel_id: null, amt: 20000, deals: 0 },
    ],
  });

  const east = rows.find((row) => row.id === '3003');
  const all = rows.find((row) => row.id === 'summary-all');
  assert.equal(east.periods.m01.operations, 0);
  assert.equal(east.periods.m01.labor, 0);
  assert.equal(east.periods.m01.laborConfigured, false);
  assert.equal(east.periods.m01.refund, 12);
  assert.equal(east.periods.m01.netRecovered, -2);
  assert.equal(all.periods.m01.actual, 12);
  assert.equal(all.periods.m01.refund, 17);
  assert.equal(all.periods.m01.netRecovered, -5);
  assert.equal(rows.some((row) => row.name === '未归属'), false);
});

test('buildCostSnapshot keeps disabled channel facts in the all-channel total only', () => {
  const { rows } = buildCostSnapshot({
    channels: [],
    costs: [{
      year_month: '2026-01',
      channel_id: 3999,
      operations_amount_yuan: 100000,
      labor_amount_yuan: 300000,
      refund_amount_yuan: 200000,
    }],
    revenue: [{ ym: '2026-01', channel_id: 3999, amt: 1000000, deals: 2 }],
  });

  const all = rows.find((row) => row.id === 'summary-all');
  assert.equal(all.periods.m01.operations, 10);
  assert.equal(all.periods.m01.labor, 0);
  assert.equal(all.periods.m01.actual, 100);
  assert.equal(all.periods.m01.refund, 20);
  assert.equal(all.periods.m01.netRecovered, 80);
  assert.equal(rows.some((row) => row.id === '3999'), false);
});

test('buildOrgSnapshot maps departments and staff source names', () => {
  const { departments, users, performanceYear } = buildOrgSnapshot({
    departments: [{ ...DEPARTMENTS[0], department_code: 'headquarters' }, ...DEPARTMENTS.slice(1)],
    staff: [{ ...STAFF[0], staff_code: 'S-2001', is_delivery: 1, is_success: 1 }, ...STAFF.slice(1)],
    salesPerformance: [{ staff_id: 2001, sales_order_count: 8, sales_recovered_yuan: 1234500 }],
    deliveryPerformance: [{ staff_id: 2001, delivery_order_count: 3, delivery_value_yuan: 880000 }],
    performanceYear: 2026,
  });
  assert.equal(departments[0].id, '1001');
  assert.equal(departments[0].code, 'headquarters');
  assert.equal(departments[0].parentId, '');
  assert.equal(departments[1].parentId, '1001');

  const u = users.find((x) => x.id === '2001');
  assert.equal(u.name, '王丽英');
  assert.equal(u.staffCode, 'S-2001');
  assert.equal(u.isSales, true);
  assert.equal(u.isDelivery, true);
  assert.equal(u.isSuccess, true);
  assert.equal(u.sourceName, 'BI 销售');
  assert.equal(u.performanceYear, 2026);
  assert.equal(u.salesOrderCount, 8);
  assert.equal(u.salesRecoveredWan, 123.45);
  assert.equal(u.deliveryOrderCount, 3);
  assert.equal(u.deliveryValueWan, 88);
  assert.equal(performanceYear, 2026);
  assert.equal(users.find((x) => x.id === '2099').sourceName, '历史人员');
  assert.equal(users.find((x) => x.id === '2099').salesOrderCount, 0);
});

test('buildDeliverySnapshot maps formal delivery facts and targets to the maintenance contract', () => {
  const result = buildDeliverySnapshot({
    orders: [{
      delivery_order_id: 910001,
      delivery_order_code: 'DEL-001',
      delivery_date: '2026-07-09',
      engineer_id: 2101,
      engineer_name: '陈晨',
      customer_name: '甲客户',
      order_price_yuan: '125000.00',
      knowledge_base_configured: 1,
    }],
    targets: [{ delivery_target_id: 7001, year_month: '2026-07', engineer_id: 2101, engineer_name: '陈晨', target_count: 16 }],
    engineers: [{ staff_id: 2101, staff_name: '陈晨' }],
  });

  assert.deepEqual(result.summary, {
    orders: [{
      deliveryId: '910001',
      deliveryCode: 'DEL-001',
      deliveryDate: '2026-07-09',
      engineerId: '2101',
      engineerName: '陈晨',
      customerName: '甲客户',
      orderValueWan: 12.5,
      knowledgebaseConfig: true,
    }],
    targets: [{ deliveryTargetId: '7001', yearMonth: '2026-07', engineerId: '2101', engineerName: '陈晨', targetOrders: 16 }],
    engineers: [{ staffId: '2101', staffName: '陈晨' }],
  });
});

test('buildChannelSnapshot maps groups and source enabled state', () => {
  const channels = [
    { channel_id: 3001, channel_name: '线上', parent_id: null, is_enabled: 1 },
    { channel_id: 3002, channel_name: '线上子类', parent_id: 3001, is_enabled: 1 },
  ];
  const sources = [
    { source_id: 7001, source_code: '1001', source_name: '百度搜索', channel_id: 3001, is_excluded: 0 },
    { source_id: 7099, source_code: '9999', source_name: '测试', channel_id: null, is_excluded: 1 },
  ];
  const { groups, sources: srcs } = buildChannelSnapshot({ channels, sources });
  assert.equal(groups[0].id, '3001');
  assert.equal(groups[0].parentId, '');
  assert.equal(groups[1].parentId, '3001');

  const s1 = srcs.find((s) => s.code === '1001');
  assert.equal(s1.groupId, '3001');
  assert.equal(s1.enabled, true);
  assert.equal(s1.excluded, false);

  const s2 = srcs.find((s) => s.code === '9999');
  assert.equal(s2.enabled, false);
  assert.equal(s2.excluded, true);
});
