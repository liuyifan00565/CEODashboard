import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';

import { CUSTOMER_WORKBOOK_SCHEMA } from '../src/lib/customerWorkbookSchema.js';
import { importCustomerWorkbook, persistCustomerWorkbook } from './customerWorkbookImport.js';

function mockConnection() {
  const calls = [];
  return {
    calls,
    async execute(sql, params = []) {
      assert.equal((sql.match(/\?/g) || []).length, params.length, `placeholder mismatch: ${sql}`);
      calls.push({ sql, params });
      if (sql.includes('SELECT channel_id FROM dim_channel')) return [[{ channel_id: 10 }], []];
      if (sql.includes('SELECT staff_id, staff_name FROM dim_staff')) {
        return [[
          { staff_id: 1, staff_name: '销售甲' },
          { staff_id: 2, staff_name: '配置乙' },
          { staff_id: 3, staff_name: '配置丙' },
        ], []];
      }
      if (sql.includes('SELECT version_id, version_name FROM dim_product_version')) {
        return [[{ version_id: 20, version_name: '卓越版' }], []];
      }
      if (sql.includes('SELECT source_id, source_name FROM dim_channel_source')) {
        return [[{ source_id: 30, source_name: '小红书' }], []];
      }
      if (sql.includes('SELECT trial_id, trial_code FROM fact_presale_trial')) {
        return [params.map((trialCode, index) => ({ trial_id: 100 + index, trial_code: trialCode })), []];
      }
      return [{ affectedRows: 1, insertId: 1 }, []];
    },
  };
}

function parsedWorkbook() {
  return {
    payments: [{
      rowNumber: 3,
      customerName: '客户 A',
      customerNameKey: '客户a',
      statDate: '2026-06-10',
      wechatGroupName: '客户 A 服务群',
      systemOwnerName: '客户 A',
      versionName: '卓越版',
      orderNo: 'SO-1',
      amountYuan: 10000,
      remark: '首款',
      trialConversion: '是',
      salesName: '销售甲',
      managerName: '经理丁',
      purchaseType: '新签',
      leadSource: '小红书',
    }],
    trials: [{
      rowNumber: 2,
      customerName: '客户A',
      customerNameKey: '客户a',
      currentOwnerName: '配置乙',
      previousOwnerName: '配置丙',
      assignedDate: '2026-06-02',
      salesName: '销售甲',
      accountOpenedDate: '2026-06-01',
      trialExpiryDate: '2026-06-15',
      stopService: '否',
      upgradeDate: '2026-06-10',
      purchasedVersion: '卓越版',
      paymentAmountYuan: 10000,
      paymentDate: '2026-06-10',
      raw: {
        销售: '销售甲',
        对接情况备注: '已成交',
        付款日期: new Date('2026-06-08T16:00:00.000Z'),
      },
    }],
    refunds: [{
      rowNumber: 2,
      customerName: '客户A',
      customerNameKey: '客户a',
      refundDate: '2026-06-20',
      paymentDate: '2026-06-10',
      refundAmountYuan: 2000,
      salesName: '销售甲',
      managerName: '经理丁',
      salesCommissionDeductionYuan: 200,
      managerCommissionDeductionYuan: 50,
    }],
  };
}

test('persists matched payment, trial profile, assignment, and independent refund with valid SQL bindings', async () => {
  const connection = mockConnection();
  await persistCustomerWorkbook(connection, parsedWorkbook(), { fileName: '6月.xlsx' });

  assert.ok(connection.calls.some((call) => call.sql.includes('INSERT INTO fact_revenue_order')));
  assert.ok(connection.calls.some((call) => call.sql.includes('INSERT INTO fact_presale_trial (')));
  assert.ok(connection.calls.some((call) => call.sql.includes('INSERT INTO fact_presale_trial_assignment')));
  const profileInsert = connection.calls.find((call) => call.sql.includes('customer_workbook_profile'));
  assert.ok(profileInsert);
  assert.equal(JSON.parse(profileInsert.params.at(-1)).付款日期, '2026-06-09');
  const refundInsert = connection.calls.find((call) => call.sql.includes('INSERT INTO fact_customer_refund'));
  assert.ok(refundInsert);
  assert.ok(refundInsert.params.includes('客户a'));
  assert.ok(refundInsert.params.includes(2000));
  assert.ok(connection.calls.some((call) => call.sql.includes('DELETE FROM fact_customer_refund') && call.params.includes('6月.xlsx')));
  assert.ok(connection.calls.some((call) => call.sql.includes('DELETE FROM fact_presale_trial')));
});

test('does not emit an empty trial IN query for payment-only workbooks', async () => {
  const connection = mockConnection();
  const parsed = parsedWorkbook();
  parsed.trials = [];
  await persistCustomerWorkbook(connection, parsed, { fileName: 'payment-only.xlsx' });
  assert.equal(connection.calls.some((call) => /trial_code IN \(\)/.test(call.sql)), false);
  assert.equal(connection.calls.some((call) => call.sql.includes('DELETE FROM fact_presale_trial')), false);
});

test('rejects an empty customer workbook before opening a database connection', async () => {
  const workbook = XLSX.utils.book_new();
  for (const schema of Object.values(CUSTOMER_WORKBOOK_SCHEMA)) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([schema.headers]), schema.sheetName);
  }
  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  let connectionRequested = false;

  await assert.rejects(
    importCustomerWorkbook(buffer, {
      actorUserId: 1,
      connectionFactory: async () => {
        connectionRequested = true;
        return mockConnection();
      },
    }),
    (error) => error.code === 'CUSTOMER_WORKBOOK_INVALID'
      && error.errors.some((item) => item.code === 'EMPTY_CUSTOMER_WORKBOOK'),
  );
  assert.equal(connectionRequested, false);
});
