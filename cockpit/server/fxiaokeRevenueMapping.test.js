// 更新时间: 2026-08-03 CST
// 更新内容: 补充北京时区归月与部门树渠道归并（含黄俊伟代理部）的测试。
// 更新时间: 2026-07-23 16:30:00 CST
// 更新内容: CRM 回款 → 订单级收入映射的口径测试。

import assert from 'node:assert/strict';
import test from 'node:test';

import { buildRevenueOrderRows, resolveChannelKey, sumRefundsByMonth, toStatDate } from './fxiaokeRevenueMapping.js';

const CUTOVER = '2026-07-01';

const dimensions = {
  versions: new Map([['创世版', 5026]]),
  channelSources: new Map(),
  staff: new Map(),
  customers: new Map([['中建西南院（四川）科技有限公司', 77]]),
};

const contract = {
  record_id: 'C1',
  payload: {
    name: '2026-07-16000001',
    product_version__c__r: '创世版',
    customer_source__c__r: '京麦',
    customer_name__c__r: '中建西南院（四川）科技有限公司',
    contract_type__c__r: '新签',
    owner__r: { id: '1000', name: '尤娜' },
  },
};

function payment(overrides) {
  return {
    record_id: 'P1',
    payload: {
      name: 'SK-001',
      life_status: 'normal',
      amount: '60000.00',
      payment_time: '1784131200000',
      contract_number__c: 'C1',
      ...overrides,
    },
  };
}

test('回款按含税金额确认收入，归因取自关联合同', () => {
  const { rows } = buildRevenueOrderRows({
    payments: [payment({})],
    contractsById: new Map([['C1', contract]]),
    dimensions,
    cutoverDate: CUTOVER,
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].amount, 60000);
  assert.equal(rows[0].versionId, 5026);
  assert.equal(rows[0].customerId, 77);
  assert.equal(rows[0].salesNameRaw, '尤娜');
  assert.equal(rows[0].contractNo, '2026-07-16000001');
});

test('作废与审批中的回款不计入收入', () => {
  const { rows, skipped } = buildRevenueOrderRows({
    payments: [payment({ life_status: 'invalid' }), payment({ record_id: 'P2', life_status: 'under_review' })],
    contractsById: new Map([['C1', contract]]),
    dimensions,
    cutoverDate: CUTOVER,
  });

  assert.equal(rows.length, 0);
  assert.equal(skipped.length, 2);
});

test('切换日之前的回款不参与映射', () => {
  const { rows, skipped } = buildRevenueOrderRows({
    payments: [payment({ payment_time: '1780272000000' })], // 2026-06
    contractsById: new Map([['C1', contract]]),
    dimensions,
    cutoverDate: CUTOVER,
  });

  assert.equal(rows.length, 0);
  assert.match(skipped[0].reason, /早于切换日/);
});

test('维度未命中时保留原始名称而不是丢弃', () => {
  const { rows } = buildRevenueOrderRows({
    payments: [payment({})],
    contractsById: new Map([['C1', contract]]),
    dimensions,
    cutoverDate: CUTOVER,
  });

  assert.equal(rows[0].channelSourceId, null);
  assert.equal(rows[0].channelNameRaw, '京麦');
  assert.equal(rows[0].staffId, null);
});

test('缺少关联合同时仍按回款金额入账', () => {
  const { rows } = buildRevenueOrderRows({
    payments: [payment({ contract_number__c: 'missing', account_id__r: '某客户' })],
    contractsById: new Map(),
    dimensions,
    cutoverDate: CUTOVER,
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].amount, 60000);
  assert.equal(rows[0].customerName, '某客户');
  assert.equal(rows[0].versionNameRaw, null);
});

test('toStatDate 处理毫秒时间戳与空值', () => {
  // 1784131200000 是北京时间 2026-07-16 零点，按 UTC 取会错成 07-15。
  assert.equal(toStatDate('1784131200000'), '2026-07-16');
  assert.equal(toStatDate(null), null);
  assert.equal(toStatDate('0'), null);
});

test('toStatDate 按北京时区归月，月初回款不落到上个月', () => {
  // 北京时间 2026-08-01 零点 = UTC 2026-07-31 16:00。
  assert.equal(toStatDate('1785513600000'), '2026-08-01');
});

test('退款按月汇总，仅计 life_status=normal 且不早于切换日', () => {
  const refunds = [
    { record_id: 'R1', payload: { life_status: 'normal', refunded_amount: '5000', original_repayment_date__c: '2026-07-17' } },
    { record_id: 'R2', payload: { life_status: 'under_review', refunded_amount: '80000', original_repayment_date__c: '2026-07-26' } },
    { record_id: 'R3', payload: { life_status: 'normal', refunded_amount: '999', original_repayment_date__c: '2026-06-30' } },
  ];

  const byMonth = sumRefundsByMonth(refunds, CUTOVER);

  assert.equal(byMonth.get('2026-07'), 5000);
  assert.equal(byMonth.has('2026-06'), false);
});

test('toStatDate 同时支持字符串日期', () => {
  assert.equal(toStatDate('2026-07-17'), '2026-07-17');
});

test('渠道沿部门树上溯，代理部与未映射部门都按实际结构处理', () => {
  // 取自 CRM 实际部门树：销售组挂在线下营销中心 (1001) 下，1001 本身不是渠道根。
  const parents = new Map([
    ['1028', '1007'], // 华东四部 → 华东销售组
    ['1013', '1006'], // 华南一部 → 华南销售组
    ['1005', '1000'], // 线上销售部 → 线上营销中心
    ['1007', '1001'],
    ['1006', '1001'],
    ['1008', '1001'],
    ['1034', '1001'], // 黄俊伟代理部与渠道部平级，不在 1008 子树内
    ['1017', '1001'], // 售前解决方案部：非销售渠道
    ['1001', '999999'],
  ]);

  assert.equal(resolveChannelKey('1028', parents), 'east');
  assert.equal(resolveChannelKey('1013', parents), 'south');
  assert.equal(resolveChannelKey('1005', parents), 'online');
  assert.equal(resolveChannelKey('1008', parents), 'agent');
  assert.equal(resolveChannelKey('1034', parents), 'agent');
  assert.equal(resolveChannelKey('1017', parents), null);
});
