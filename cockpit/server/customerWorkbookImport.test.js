import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';

import { CUSTOMER_WORKBOOK_SCHEMA } from '../src/lib/customerWorkbookSchema.js';
import { importCustomerWorkbook, persistCustomerWorkbook } from './customerWorkbookImport.js';

function mockConnection({
  duplicateOrderNos = [],
  orderConflicts = [],
  failOrderInsert = false,
  revenueOrders = null,
} = {}) {
  const calls = [];
  const storedRevenueOrders = revenueOrders?.map((row) => ({ ...row })) ?? null;
  return {
    calls,
    revenueOrders: storedRevenueOrders,
    async execute(sql, params = []) {
      assert.equal((sql.match(/\?/g) || []).length, params.length, `placeholder mismatch: ${sql}`);
      calls.push({ sql, params });
      if (sql.includes('DELETE FROM fact_revenue_order') && storedRevenueOrders) {
        const before = storedRevenueOrders.length;
        for (let index = storedRevenueOrders.length - 1; index >= 0; index -= 1) {
          const row = storedRevenueOrders[index];
          if (row.source_workbook === params[0]
            && row.source_sheet === '销售回款表明细'
            && (!sql.includes('import_batch_id IS NULL') || row.import_batch_id == null)) {
            storedRevenueOrders.splice(index, 1);
          }
        }
        return [{ affectedRows: before - storedRevenueOrders.length }, []];
      }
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
      if (sql.includes('FROM JSON_TABLE') && sql.includes('GROUP BY candidate.order_no')) {
        return [duplicateOrderNos, []];
      }
      if (sql.includes('FROM fact_revenue_order existing') && sql.includes('JOIN JSON_TABLE')) {
        return [orderConflicts, []];
      }
      if (failOrderInsert && sql.includes('INSERT INTO fact_revenue_order')) {
        const error = new Error('Duplicate entry for order number');
        error.code = 'ER_DUP_ENTRY';
        throw error;
      }
      if (sql.includes('INSERT INTO fact_revenue_order') && storedRevenueOrders) {
        storedRevenueOrders.push({
          id: 'replacement',
          source_workbook: params[17],
          source_sheet: '销售回款表明细',
          import_batch_id: null,
        });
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

function validPaymentWorkbookBuffer() {
  const workbook = XLSX.utils.book_new();
  const paymentValues = {
    发放日期: '2026-06-10',
    福客系统负责人: '客户 A',
    订单号: 'CW-1',
    需计算回款: 10000,
  };
  for (const [key, schema] of Object.entries(CUSTOMER_WORKBOOK_SCHEMA)) {
    const rows = [schema.headers];
    if (key === 'payments') rows.push(schema.headers.map((header) => paymentValues[header] ?? null));
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), schema.sheetName);
  }
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

function validRefundWorkbookBuffer() {
  const workbook = XLSX.utils.book_new();
  const refundValues = {
    退款客户: '客户 A',
    退款时间: '2026-06-20',
    回款时间: '2026-06-10',
    退款金额: 2000,
  };
  for (const [key, schema] of Object.entries(CUSTOMER_WORKBOOK_SCHEMA)) {
    const rows = [schema.headers];
    if (key === 'refunds') rows.push(schema.headers.map((header) => refundValues[header] ?? null));
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), schema.sheetName);
  }
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

function importConnection({ failSupersede = false, orderConflicts = [], existingRevenueOrders = [] } = {}) {
  const calls = [];
  const events = [];
  return {
    calls,
    events,
    async beginTransaction() { events.push('begin'); },
    async commit() { events.push('commit'); },
    async rollback() { events.push('rollback'); },
    async end() { events.push('end'); },
    async execute(sql, params = []) {
      assert.equal((sql.match(/\?/g) || []).length, params.length, `placeholder mismatch: ${sql}`);
      const normalized = sql.replace(/\s+/g, ' ').trim();
      calls.push({ sql: normalized, params });
      if (normalized.includes('GET_LOCK')) {
        events.push('lock');
        return [[{ acquired: 1 }], []];
      }
      if (normalized.includes('RELEASE_LOCK')) {
        events.push('unlock');
        return [[{ released: 1 }], []];
      }
      if (normalized.startsWith('SELECT u.is_enabled')) {
        return [[{
          is_enabled: 1,
          must_change_password: 0,
          role_key: 'admin',
          can_write_business_data: 1,
        }], []];
      }
      if (normalized.startsWith('SELECT COUNT(*) AS row_count FROM fact_revenue_order')) {
        const fileName = params[0];
        const rows = existingRevenueOrders.filter((row) => (
          row.source_workbook === fileName
          && row.source_sheet === '销售回款表明细'
          && (!normalized.includes('import_batch_id IS NULL') || row.import_batch_id == null)
        ));
        return [[{ row_count: rows.length }], []];
      }
      if (normalized.startsWith('SELECT channel_id FROM dim_channel')) return [[{ channel_id: 10 }], []];
      if (normalized.startsWith('SELECT staff_id, staff_name FROM dim_staff')) return [[], []];
      if (normalized.startsWith('SELECT version_id, version_name FROM dim_product_version')) return [[], []];
      if (normalized.startsWith('SELECT source_id, source_name FROM dim_channel_source')) return [[], []];
      if (normalized.includes('FROM JSON_TABLE') && normalized.includes('GROUP BY candidate.order_no')) return [[], []];
      if (normalized.includes('FROM fact_revenue_order existing') && normalized.includes('JOIN JSON_TABLE')) {
        return [orderConflicts, []];
      }
      if (normalized.startsWith('INSERT INTO fact_revenue_order')) events.push('write');
      if (normalized.startsWith('INSERT INTO admin_audit_log')) {
        events.push('audit');
        return [{ affectedRows: 1, insertId: 77 }, []];
      }
      if (normalized.startsWith('SELECT DISTINCT cs.change_set_id')) {
        return [[{ change_set_id: 501 }], []];
      }
      if (normalized.startsWith('INSERT INTO business_daily_dataset_state')) {
        events.push('supersede');
        if (failSupersede) throw new Error('dataset state unavailable');
      }
      return [{ affectedRows: 1, insertId: 1 }, []];
    },
  };
}

test('persists matched payment, trial profile, assignment, and independent refund with valid SQL bindings', async () => {
  const connection = mockConnection();
  await persistCustomerWorkbook(connection, parsedWorkbook(), { fileName: '6月.xlsx' });

  assert.ok(connection.calls.some((call) => call.sql.includes('INSERT INTO fact_revenue_order')));
  const paymentInsert = connection.calls.find((call) => call.sql.includes('INSERT INTO fact_revenue_order'));
  assert.doesNotMatch(paymentInsert.sql, /ON DUPLICATE KEY UPDATE/);
  const workbookDeleteIndex = connection.calls.findIndex((call) => call.sql.includes('DELETE FROM fact_revenue_order'));
  const conflictPreflightIndex = connection.calls.findIndex((call) => call.sql.includes('FROM fact_revenue_order existing'));
  const paymentInsertIndex = connection.calls.indexOf(paymentInsert);
  assert.ok(workbookDeleteIndex >= 0 && workbookDeleteIndex < conflictPreflightIndex);
  assert.ok(conflictPreflightIndex < paymentInsertIndex);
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

test('replaces null-batch customer payments while preserving same-file June batch rows', async () => {
  const connection = mockConnection({
    revenueOrders: [
      {
        id: 'customer-old',
        source_workbook: '6月.xlsx',
        source_sheet: '销售回款表明细',
        import_batch_id: null,
      },
      {
        id: 'june-batch',
        source_workbook: '6月.xlsx',
        source_sheet: '销售回款表明细',
        import_batch_id: '9007199254740993',
      },
    ],
  });

  await persistCustomerWorkbook(connection, parsedWorkbook(), { fileName: '6月.xlsx' });

  const paymentDelete = connection.calls.find((call) => call.sql.includes('DELETE FROM fact_revenue_order'));
  assert.match(paymentDelete.sql, /source_sheet = '销售回款表明细' AND import_batch_id IS NULL/);
  assert.equal(connection.revenueOrders.some((row) => row.id === 'customer-old'), false);
  assert.equal(connection.revenueOrders.some((row) => row.id === 'june-batch'), true);
  assert.equal(connection.revenueOrders.some((row) => row.id === 'replacement'), true);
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

test('rejects duplicate payment order numbers after deleting only the current workbook rows', async () => {
  const parsed = parsedWorkbook();
  parsed.payments.push({ ...parsed.payments[0], rowNumber: 4 });
  const connection = mockConnection({ duplicateOrderNos: [{ order_no: 'SO-1' }] });

  await assert.rejects(
    persistCustomerWorkbook(connection, parsed, { fileName: '6月.xlsx' }),
    (error) => error.code === 'CUSTOMER_ORDER_NO_CONFLICT'
      && error.statusCode === 409
      && /本次工作簿中重复/.test(error.errors[0]?.message),
  );
  assert.ok(connection.calls.some((call) => call.sql.includes('DELETE FROM fact_revenue_order')));
  assert.equal(connection.calls.some((call) => call.sql.includes('INSERT INTO fact_revenue_order')), false);
});

test('rejects a payment order number owned by another source without updating that row', async () => {
  const connection = mockConnection({
    orderConflicts: [{ order_no: 'SO-1', source_workbook: '自营收入.xlsx', source_sheet: '6月' }],
  });

  await assert.rejects(
    persistCustomerWorkbook(connection, parsedWorkbook(), { fileName: '6月.xlsx' }),
    (error) => error.code === 'CUSTOMER_ORDER_NO_CONFLICT'
      && /自营收入\.xlsx \/ 6月/.test(error.errors[0]?.message),
  );
  assert.equal(connection.calls.some((call) => call.sql.includes('INSERT INTO fact_revenue_order')), false);
});

test('maps a final unique-key race to an explicit customer order conflict', async () => {
  const connection = mockConnection({ failOrderInsert: true });

  await assert.rejects(
    persistCustomerWorkbook(connection, parsedWorkbook(), { fileName: '6月.xlsx' }),
    (error) => error.code === 'CUSTOMER_ORDER_NO_CONFLICT'
      && error.statusCode === 409
      && /重新加载/.test(error.errors[0]?.message),
  );
});

test('stales revenue authority previews without superseding unrelated webpage corrections', async () => {
  const connection = importConnection();
  const result = await importCustomerWorkbook(validPaymentWorkbookBuffer(), {
    actorUserId: 42,
    fileName: '6月客户.xlsx',
    connectionFactory: async () => connection,
  });

  assert.equal(result.ok, true);
  assert.deepEqual(connection.events, ['lock', 'begin', 'write', 'audit', 'supersede', 'supersede', 'commit', 'unlock', 'end']);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('UPDATE business_daily_change_set')), false);
  const datasetStates = connection.calls.filter((call) => call.sql.startsWith('INSERT INTO business_daily_dataset_state'));
  assert.deepEqual(datasetStates.map((call) => call.params), [
    ['revenue_daily', 'business'],
    ['revenue_order', 'business'],
  ]);
});

test('existing customer-payment count includes null-batch rows but ignores same-name imported batches', async () => {
  const cases = [
    { import_batch_id: null, expectedInvalidations: 2 },
    { import_batch_id: '9007199254740993', expectedInvalidations: 0 },
  ];
  for (const item of cases) {
    const fileName = '6月客户.xlsx';
    const connection = importConnection({
      existingRevenueOrders: [{
        source_workbook: fileName,
        source_sheet: '销售回款表明细',
        import_batch_id: item.import_batch_id,
      }],
    });
    const result = await importCustomerWorkbook(validRefundWorkbookBuffer(), {
      actorUserId: 42,
      fileName,
      connectionFactory: async () => connection,
    });

    assert.equal(result.rowCounts.payments, 0);
    const countRead = connection.calls.find((call) => call.sql.startsWith('SELECT COUNT(*) AS row_count FROM fact_revenue_order'));
    assert.match(countRead.sql, /source_sheet = '销售回款表明细' AND import_batch_id IS NULL/);
    assert.equal(
      connection.calls.filter((call) => call.sql.startsWith('INSERT INTO business_daily_dataset_state')).length,
      item.expectedInvalidations,
    );
  }
});

test('rolls back customer workbook writes and audit when correction invalidation fails', async () => {
  const connection = importConnection({ failSupersede: true });

  await assert.rejects(
    importCustomerWorkbook(validPaymentWorkbookBuffer(), {
      actorUserId: 42,
      fileName: '6月客户.xlsx',
      connectionFactory: async () => connection,
    }),
    /dataset state unavailable/,
  );

  assert.deepEqual(connection.events, ['lock', 'begin', 'write', 'audit', 'supersede', 'rollback', 'unlock', 'end']);
});

test('rolls back the current workbook deletion when an order number belongs to another source', async () => {
  const connection = importConnection({
    orderConflicts: [{ order_no: 'CW-1', source_workbook: '自营收入.xlsx', source_sheet: '6月' }],
  });

  await assert.rejects(
    importCustomerWorkbook(validPaymentWorkbookBuffer(), {
      actorUserId: 42,
      fileName: '6月客户.xlsx',
      connectionFactory: async () => connection,
    }),
    (error) => error.code === 'CUSTOMER_ORDER_NO_CONFLICT',
  );

  assert.deepEqual(connection.events, ['lock', 'begin', 'rollback', 'unlock', 'end']);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('INSERT INTO admin_audit_log')), false);
});
