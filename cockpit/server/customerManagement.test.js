import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { buildCustomerManagementPayload } from './customerManagement.js';

const serverSource = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const viteSource = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');

test('registers authenticated customer reads and write-guarded workbook imports in production and Vite', () => {
  for (const source of [serverSource, viteSource]) {
    assert.match(source, /\/api\/customer-management/);
    assert.match(source, /handleCustomerManagementRequest/);
    assert.match(source, /requireAuth\(handleCustomerManagementRequest\)/);
    assert.match(source, /\/api\/admin\/customer-workbook\/import/);
    assert.match(source, /handleCustomerWorkbookImportRequest/);
    assert.match(source, /requireMaintenanceWriteAccess/);
  }
});

test('matches trial, payment, and refund rows by normalized customer name', () => {
  const payload = buildCustomerManagementPayload({
    trialRows: [{
      trial_id: 1,
      trial_code: 'trial-1',
      customer_name: ' 星河 商贸 ',
      account_opened_date: '2026-06-01',
      trial_start_date: '2026-06-01',
      current_expiry_date: '2026-06-15',
      status: 'won',
      actual_deal_amount_yuan: 10000,
      config_owner_name: '配置甲',
      purchased_version_name: '卓越版',
      updated_at: '2026-06-10 10:00:00',
    }],
    orderRows: [{
      order_id: 2,
      customer_name: '星河商贸',
      stat_date: '2026-06-10',
      sales_amount_yuan: 10000,
      refund_amount_yuan: 0,
      order_type: 'new',
      order_no: 'SO-1',
      sales_name_raw: '销售乙',
      version_name_raw: '卓越版',
      updated_at: '2026-06-10 12:00:00',
    }],
    refundRows: [{
      refund_id: 3,
      customer_name: '星河\u200B商贸',
      refund_at: '2026-06-20 09:00:00',
      payment_at: '2026-06-10 12:00:00',
      refund_amount_yuan: 2500,
      sales_name_raw: '销售乙',
      updated_at: '2026-06-20 09:00:00',
    }],
  });

  assert.equal(payload.total, 1);
  assert.equal(payload.rows[0].customerName, '星河 商贸');
  assert.equal(payload.rows[0].cumulativePaymentYuan, 10000);
  assert.equal(payload.rows[0].cumulativeRefundYuan, 2500);
  assert.equal(payload.rows[0].netPaymentYuan, 7500);
  assert.deepEqual(payload.rows[0].matchSources, ['payment', 'refund', 'trial']);
  assert.equal(payload.rows[0].payments.length, 1);
  assert.equal(payload.rows[0].refunds.length, 1);
  assert.equal(payload.rows[0].trials.length, 1);
});

test('uses stable customer ids to merge approved aliases across business facts', () => {
  const payload = buildCustomerManagementPayload({
    trialRows: [{
      trial_id: 1,
      customer_id: '9007199254740993',
      canonical_customer_name: '星河商贸有限公司',
      customer_name: '星河商贸',
      status: 'won',
    }],
    orderRows: [{
      order_id: 2,
      customer_id: '9007199254740993',
      canonical_customer_name: '星河商贸有限公司',
      customer_name: '星河贸易',
      sales_amount_yuan: 8000,
      refund_amount_yuan: 500,
      order_type: 'new',
    }],
    refundRows: [{
      refund_id: 3,
      customer_id: '9007199254740993',
      canonical_customer_name: '星河商贸有限公司',
      customer_name: '星河客户',
      refund_amount_yuan: 500,
    }],
  });

  assert.equal(payload.total, 1);
  assert.equal(payload.rows[0].id, '9007199254740993');
  assert.equal(payload.rows[0].customerName, '星河商贸有限公司');
  assert.equal(payload.rows[0].cumulativePaymentYuan, 8000);
  assert.equal(payload.rows[0].cumulativeRefundYuan, 500);
});

test('merges legacy null-id facts into one uniquely matched stable customer name', () => {
  const payload = buildCustomerManagementPayload({
    customerIdentityRows: [{ customer_id: '9007199254740993', normalized_name: '星河商贸' }],
    trialRows: [{
      trial_id: 1,
      customer_id: '9007199254740993',
      canonical_customer_name: '星河商贸',
      customer_name: '星河商贸',
      status: 'won',
    }],
    orderRows: [{
      order_id: 2,
      customer_id: null,
      system_owner_name: '星河 商贸',
      sales_amount_yuan: 8000,
      refund_amount_yuan: 0,
      order_type: 'new',
    }],
    refundRows: [{
      refund_id: 3,
      customer_id: null,
      customer_name: '星河商贸',
      refund_amount_yuan: 500,
    }],
  });

  assert.equal(payload.total, 1);
  assert.equal(payload.rows[0].customerId, '9007199254740993');
  assert.equal(payload.rows[0].cumulativePaymentYuan, 8000);
  assert.equal(payload.rows[0].cumulativeRefundYuan, 500);
});

test('does not guess a stable customer for an ambiguous exact normalized name', () => {
  const payload = buildCustomerManagementPayload({
    customerIdentityRows: [
      { customer_id: '101', normalized_name: '同名客户' },
      { customer_id: '102', normalized_name: '同名客户' },
    ],
    trialRows: [
      { trial_id: 1, customer_id: '101', customer_name: '同名客户', status: 'active' },
      { trial_id: 2, customer_id: '102', customer_name: '同名客户', status: 'active' },
    ],
    orderRows: [{
      order_id: 3,
      customer_id: null,
      customer_name: '同名客户',
      sales_amount_yuan: 1000,
      refund_amount_yuan: 0,
      order_type: 'new',
    }],
  });

  assert.equal(payload.total, 3);
  const unmatched = payload.rows.find((row) => row.customerId === null);
  assert.ok(unmatched);
  assert.equal(unmatched.cumulativePaymentYuan, 1000);
});

test('keeps accent-distinct normalized customer names separate', () => {
  const payload = buildCustomerManagementPayload({
    orderRows: [
      { order_id: 1, customer_name: 'Cafe', sales_amount_yuan: 1000, refund_amount_yuan: 0, order_type: 'new' },
      { order_id: 2, customer_name: 'Café', sales_amount_yuan: 2000, refund_amount_yuan: 0, order_type: 'new' },
    ],
  });

  assert.equal(payload.total, 2);
});

test('keeps different exact normalized names as separate customers and includes order refunds once', () => {
  const payload = buildCustomerManagementPayload({
    orderRows: [
      { order_id: 1, customer_name: '客户甲', sales_amount_yuan: 5000, refund_amount_yuan: 1000, order_type: 'new' },
      { order_id: 2, customer_name: '客户乙', sales_amount_yuan: 3000, refund_amount_yuan: 0, order_type: 'new' },
    ],
  });
  assert.equal(payload.total, 2);
  const customer = payload.rows.find((row) => row.customerName === '客户甲');
  assert.equal(customer.cumulativePaymentYuan, 5000);
  assert.equal(customer.cumulativeRefundYuan, 1000);
  assert.equal(customer.netPaymentYuan, 4000);
});

test('matches payments by system owner and treats independent refund detail as authoritative', () => {
  const payload = buildCustomerManagementPayload({
    trialRows: [{ trial_id: 1, customer_name: '客户甲', status: 'won' }],
    orderRows: [{
      order_id: 2,
      customer_name: '订单联系人（非负责人）',
      system_owner_name: '客户甲',
      stat_date: '2026-06-10',
      sales_amount_yuan: 5000,
      refund_amount_yuan: 1000,
      order_type: 'new',
    }],
    refundRows: [{
      refund_id: 3,
      customer_name: '客户甲',
      refund_at: '2026-06-20 09:00:00',
      payment_at: '2026-06-10 00:00:00',
      refund_amount_yuan: 1000,
      manager_name_raw: '经理甲',
      sales_commission_deduction_yuan: 100,
      manager_commission_deduction_yuan: 20,
    }],
  });

  assert.equal(payload.total, 1);
  assert.equal(payload.rows[0].customerName, '客户甲');
  assert.equal(payload.rows[0].cumulativePaymentYuan, 5000);
  assert.equal(payload.rows[0].cumulativeRefundYuan, 1000);
  assert.equal(payload.rows[0].netPaymentYuan, 4000);
  assert.equal(payload.rows[0].refunds.length, 1);
  assert.equal(payload.rows[0].refunds[0].managerName, '经理甲');
  assert.equal(payload.rows[0].refunds[0].salesCommissionDeductionYuan, 100);
  assert.equal(payload.rows[0].refunds[0].managerCommissionDeductionYuan, 20);
});

test('ignores zero-value independent refunds so legacy order refunds remain visible', () => {
  const payload = buildCustomerManagementPayload({
    orderRows: [{
      order_id: 8,
      customer_name: '客户丙',
      stat_date: '2026-06-10',
      sales_amount_yuan: 5000,
      refund_amount_yuan: 700,
      order_type: 'new',
    }],
    refundRows: [{
      refund_id: 9,
      customer_name: '客户丙',
      refund_at: '2026-06-20 09:00:00',
      refund_amount_yuan: 0,
    }],
  });

  assert.equal(payload.total, 1);
  assert.equal(payload.rows[0].cumulativeRefundYuan, 700);
  assert.equal(payload.rows[0].refunds.length, 1);
  assert.equal(payload.rows[0].refunds[0].id, 'order-8');
});

test('reads trial payment and lifecycle dates from their exact workbook profile fields', () => {
  const payload = buildCustomerManagementPayload({
    trialRows: [{
      trial_id: 10,
      trial_code: 'trial-10',
      customer_name: '客户丁',
      deal_at: '2026-06-12 00:00:00',
      status: 'won',
      profile_payload: JSON.stringify({
        销售: '销售甲',
        前配置员是谁: '配置甲',
        这个客户从几号开始接入你手上的: '2026-06-03T00:00:00.000Z',
        升级日期: '2026-06-12T00:00:00.000Z',
        付款日期: '2026-06-09T00:00:00.000Z',
        '实际转接售中日期（落实到有售中具体人员接手的日期，进群）': '2026-06-14T00:00:00.000Z',
      }),
    }],
  });

  const trial = payload.rows[0].trials[0];
  assert.equal(trial.salesOwner, '销售甲');
  assert.equal(trial.previousConfigOwner, '配置甲');
  assert.equal(trial.assignedDate, '2026-06-03');
  assert.equal(trial.upgradeDate, '2026-06-12');
  assert.equal(trial.paymentDate, '2026-06-09');
  assert.equal(trial.transferDate, '2026-06-14');
});
