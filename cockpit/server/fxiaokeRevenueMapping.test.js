// 更新时间: 2026-07-23 16:30:00 CST
// 更新内容: CRM 回款 → 订单级收入映射的口径测试。

import assert from 'node:assert/strict';
import test from 'node:test';

import { buildRevenueOrderRows, sumRefundsByMonth, toStatDate } from './fxiaokeRevenueMapping.js';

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
  assert.equal(toStatDate('1784131200000'), '2026-07-15');
  assert.equal(toStatDate(null), null);
  assert.equal(toStatDate('0'), null);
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
