import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  parseSelfOperatedRevenueWorkbook,
  persistSelfOperatedRevenue,
  selfOperatedRevenueImportCutoff,
} from './selfOperatedRevenueImport.js';

const workbookPath = process.env.SELF_OPERATED_REVENUE_TEST_XLSX;

test('full replacement supersedes deleted order heads and append tracks both sides of a year move', () => {
  const source = fs.readFileSync(new URL('./selfOperatedRevenueImport.js', import.meta.url), 'utf8');
  assert.match(source, /revenue_order: replaceExisting[\s\S]*\? \{ all: true \}/);
  assert.match(source, /YEAR\(stat_date\) AS revenue_year/);
  assert.match(source, /matchedOrders\.forEach/);
  assert.match(source, /DELETE FROM fact_revenue_order[\s\S]*import_batch_id IS NOT NULL/);
});

const importSchemaColumns = [
  { COLUMN_NAME: 'stat_date', IS_NULLABLE: 'YES' },
  { COLUMN_NAME: 'channel_source_id' },
  { COLUMN_NAME: 'net_amount_yuan' },
  { COLUMN_NAME: 'order_no', IS_NULLABLE: 'NO' },
  { COLUMN_NAME: 'other_note' },
  { COLUMN_NAME: 'source_row_hash' },
];

const importSchemaIndexes = [
  { INDEX_NAME: 'idx_revenue_order_channel_source' },
  { INDEX_NAME: 'uk_revenue_order_source_row_hash' },
  { INDEX_NAME: 'uq_fact_revenue_order_order_no' },
];

function appendRevenueRow(overrides = {}) {
  return {
    stat_date: '2026-01-15',
    sales_name_raw: null,
    channel_name_raw: null,
    version_name_raw: null,
    order_no: 'SO-APPEND-1',
    customer_name: null,
    wechat_group_name: null,
    system_owner_name: null,
    sales_amount_yuan: 100,
    price_amount_yuan: 100,
    refund_amount_yuan: 0,
    order_type: 'self_operated',
    remark: null,
    other_note: null,
    source_workbook: 'self.xlsx',
    source_sheet: '1月',
    source_row_no: 2,
    source_row_hash: 'd'.repeat(64),
    ...overrides,
  };
}

function parsedAppendRows(rows) {
  return {
    rows,
    summary: {
      totalRows: rows.length,
      datedRows: rows.filter((row) => row.stat_date).length,
      undatedRows: rows.filter((row) => !row.stat_date).length,
      salesAmountYuan: rows.reduce((sum, row) => sum + row.sales_amount_yuan, 0),
      refundAmountYuan: rows.reduce((sum, row) => sum + row.refund_amount_yuan, 0),
      netAmountYuan: rows.reduce((sum, row) => sum + row.sales_amount_yuan - row.refund_amount_yuan, 0),
      staffNames: [],
      sourceNames: [],
    },
  };
}

function appendImportConnection({ existingOrder = null, duplicateOrder = null, failInsert = false } = {}) {
  const calls = [];
  const events = [];
  const connection = {
    calls,
    events,
    beginTransaction: async () => events.push('begin'),
    commit: async () => events.push('commit'),
    rollback: async () => events.push('rollback'),
    execute: async (sql, params = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      calls.push({ sql: normalized, params });
      if (normalized.includes('GET_LOCK')) return [[{ acquired: 1 }]];
      if (normalized.includes('RELEASE_LOCK')) {
        events.push('release-lock');
        return [[{ released: 1 }]];
      }
      if (normalized.includes('INFORMATION_SCHEMA.COLUMNS')) return [[...importSchemaColumns]];
      if (normalized.includes('INFORMATION_SCHEMA.STATISTICS')) return [[...importSchemaIndexes]];
      if (normalized.includes('FROM JSON_TABLE') && normalized.includes('HAVING COUNT(*) > 1')) {
        return [duplicateOrder ? [{ order_no: duplicateOrder }] : []];
      }
      if (normalized.startsWith('SELECT CAST(order_id AS CHAR) AS order_id')) {
        return [existingOrder ? [{ order_no_matches: 1, ...existingOrder }] : []];
      }
      if (normalized.startsWith('SELECT channel_id FROM dim_channel')) return [[{ channel_id: '3001' }]];
      if (normalized.startsWith('SELECT department_id FROM dim_department')) return [[{ department_id: '2001' }]];
      if (normalized.startsWith('INSERT INTO import_batch')) return [{ insertId: '9701' }];
      if (normalized.startsWith('INSERT INTO fact_revenue_order') && failInsert) {
        const error = new Error('duplicate');
        error.code = 'ER_DUP_ENTRY';
        throw error;
      }
      if (normalized.startsWith('SELECT record_uid FROM fact_revenue_order')) {
        return [[{ record_uid: existingOrder?.record_uid || '00000000-0000-4000-8000-000000009701' }]];
      }
      if (normalized.startsWith('SELECT CAST(item.item_id AS CHAR)')) return [[]];
      return [{ affectedRows: 1 }];
    },
  };
  return connection;
}

test('self-operated daily cutoff follows Beijing D-1 on ordinary, month-start, and year-start days', () => {
  assert.deepEqual(selfOperatedRevenueImportCutoff(Date.parse('2026-07-17T09:00:00+08:00')), {
    today: '2026-07-17',
    reportingDate: '2026-07-16',
  });
  assert.deepEqual(selfOperatedRevenueImportCutoff(Date.parse('2026-08-01T00:30:00+08:00')), {
    today: '2026-08-01',
    reportingDate: '2026-07-31',
  });
  assert.deepEqual(selfOperatedRevenueImportCutoff(Date.parse('2027-01-01T00:30:00+08:00')), {
    today: '2027-01-01',
    reportingDate: '2026-12-31',
  });
});

test('rejects self-operated D0 and future actuals before schema reads or writes', async () => {
  let databaseCalls = 0;
  const connection = {
    beginTransaction: async () => { databaseCalls += 1; },
    execute: async () => { databaseCalls += 1; return [[]]; },
  };
  const cases = [
    ['2026-07-17', '2026-07-17T09:00:00+08:00'],
    ['2026-08-01', '2026-08-01T00:30:00+08:00'],
    ['2027-01-01', '2027-01-01T00:30:00+08:00'],
  ];

  for (const [statDate, now] of cases) {
    await assert.rejects(
      persistSelfOperatedRevenue(connection, {
        rows: [{ stat_date: statDate }],
        summary: {},
      }, { now: Date.parse(now) }),
      /自营收入包含 D0 或未来实际/,
    );
  }
  assert.equal(databaseCalls, 0);
});

test('parses the supplied self-operated workbook without duplicating the combined sheet', { skip: !workbookPath }, () => {
  const parsed = parseSelfOperatedRevenueWorkbook(fs.readFileSync(workbookPath), 'revenue.xlsx');
  assert.equal(parsed.summary.totalRows, 565);
  assert.equal(parsed.summary.datedRows, 558);
  assert.equal(parsed.summary.undatedRows, 7);
  assert.equal(parsed.summary.salesAmountYuan, 4033103.5);
  assert.equal(parsed.summary.refundAmountYuan, 16904.5);
  assert.equal(parsed.summary.netAmountYuan, 4016199);
  assert.deepEqual(parsed.summary.staffNames, ['张栩鸿', '林宝庆', '蔡心如', '郑晓敏', '闫文文', '陈妙敏', '黄俊伟', '黄李莉']);
  assert.equal(parsed.rows.find((row) => row.source_sheet === '2月')?.channel_name_raw, '微信社群');
  assert.equal(parsed.rows.find((row) => row.source_sheet === '2月')?.customer_name, 'i');
  assert.equal(parsed.rows.find((row) => row.source_sheet === '4月')?.other_note, null);
  assert.equal(parsed.rows.at(-1).sales_amount_yuan, -15800);
});

test('uses database auto-increment IDs for imported dimensions and batches', () => {
  const source = fs.readFileSync(new URL('./selfOperatedRevenueImport.js', import.meta.url), 'utf8');
  assert.match(source, /requiredInsertId\(insertResult, 'dim_staff'\)/);
  assert.match(source, /requiredInsertId\(insertResult, 'dim_channel_source'\)/);
  assert.match(source, /requiredInsertId\(insertResult, 'dim_product_version'\)/);
  assert.match(source, /requiredInsertId\(batchResult, 'import_batch'\)/);
  assert.doesNotMatch(source, /nextId|COALESCE\(MAX/);
  assert.doesNotMatch(source, /INSERT INTO import_batch \(batch_id/);
  assert.doesNotMatch(source, /table: 'fact_compute_|table: 'biz_compute_target_monthly/);
  assert.match(source, /opening_metric_type IS NULL OR opening_metric_type <> \?/);
  assert.match(source, /external_compute_new_customer/);
  assert.doesNotMatch(source, /ON DUPLICATE KEY UPDATE/);
});

test('empty self-operated import is rejected before schema reads, lock, transaction, or deletes', async () => {
  let touched = false;
  const connection = {
    async execute() { touched = true; throw new Error('database must not be touched'); },
    async beginTransaction() { touched = true; },
  };
  await assert.rejects(
    persistSelfOperatedRevenue(connection, { rows: [], summary: {} }),
    (error) => error.code === 'EMPTY_SELF_OPERATED_REVENUE_IMPORT' && error.statusCode === 400,
  );
  assert.equal(touched, false);
});

test('keeps order refunds in revenue facts without overwriting maintained costs', async () => {
  const statements = [];
  const events = [];
  const connection = {
    beginTransaction: async () => events.push('begin'),
    commit: async () => events.push('commit'),
    rollback: async () => events.push('rollback'),
    execute: async (sql, params = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push({ sql: normalized, params });
      if (normalized.includes('GET_LOCK')) {
        events.push('get-lock');
        return [[{ acquired: 1 }]];
      }
      if (normalized.includes('RELEASE_LOCK')) {
        events.push('release-lock');
        return [[{ released: 1 }]];
      }
      if (normalized.includes("TABLE_NAME = 'fact_revenue_order'") && normalized.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return [[
          { COLUMN_NAME: 'stat_date', IS_NULLABLE: 'YES' },
          { COLUMN_NAME: 'channel_source_id' },
          { COLUMN_NAME: 'net_amount_yuan' },
          { COLUMN_NAME: 'order_no', IS_NULLABLE: 'NO' },
          { COLUMN_NAME: 'other_note' },
          { COLUMN_NAME: 'source_row_hash' },
        ]];
      }
      if (normalized.includes("TABLE_NAME = 'fact_revenue_order'") && normalized.includes('INFORMATION_SCHEMA.STATISTICS')) {
        return [[
          { INDEX_NAME: 'idx_revenue_order_channel_source' },
          { INDEX_NAME: 'uk_revenue_order_source_row_hash' },
          { INDEX_NAME: 'uq_fact_revenue_order_order_no' },
        ]];
      }
      if (normalized.includes('FROM JSON_TABLE') && normalized.includes('HAVING COUNT(*) > 1')) return [[]];
      if (normalized.startsWith('SELECT CAST(order_id AS CHAR) AS order_id')) return [[]];
      if (normalized.startsWith('SELECT channel_id FROM dim_channel')) return [[{ channel_id: 3001 }]];
      if (normalized.startsWith('SELECT department_id FROM dim_department')) return [[{ department_id: 2001 }]];
      if (normalized.startsWith('INSERT INTO import_batch')) return [{ insertId: 9401 }];
      if (normalized.startsWith('SELECT record_uid FROM fact_revenue_order')) return [[
        { record_uid: '00000000-0000-4000-8000-000000009401' },
      ]];
      if (normalized.startsWith('SELECT CAST(item.item_id AS CHAR)')) {
        return [[{ item_id: 8001, change_set_id: 801 }]];
      }
      if (normalized.startsWith('INSERT INTO business_daily_dataset_state')) events.push('supersede');
      if (normalized.startsWith("SELECT DATE_FORMAT(stat_date, '%Y-%m')")) {
        return [[
          { year_month: '2026-01', channel_id: 3001, refund_amount_yuan: '12.34' },
          { year_month: '2027-02', channel_id: 3001, refund_amount_yuan: '56.78' },
        ]];
      }
      return [{ affectedRows: 1 }];
    },
  };
  const row = {
    stat_date: '2026-01-15',
    sales_name_raw: null,
    channel_name_raw: null,
    version_name_raw: null,
    order_no: 'SO-1',
    customer_name: null,
    wechat_group_name: null,
    system_owner_name: null,
    sales_amount_yuan: 100,
    price_amount_yuan: 100,
    refund_amount_yuan: 12.34,
    order_type: 'self_operated',
    remark: null,
    other_note: null,
    source_workbook: 'self.xlsx',
    source_sheet: '1月',
    source_row_no: 2,
    source_row_hash: 'a'.repeat(64),
  };
  const undatedRow = { ...row, stat_date: null, order_no: 'SO-2', source_row_no: 3, source_row_hash: 'b'.repeat(64) };
  const nextYearRow = { ...row, stat_date: '2027-02-01', order_no: 'SO-3', source_row_no: 4, source_row_hash: 'c'.repeat(64) };
  const parsed = {
    rows: [row, undatedRow, nextYearRow],
    summary: {
      totalRows: 3,
      datedRows: 2,
      undatedRows: 1,
      salesAmountYuan: 300,
      refundAmountYuan: 37.02,
      netAmountYuan: 262.98,
      staffNames: [],
      sourceNames: [],
    },
  };

  const result = await persistSelfOperatedRevenue(connection, parsed, {
    replaceExisting: false,
    now: Date.parse('2028-03-01T09:00:00+08:00'),
  });

  assert.equal(result.batchId, '9401');
  assert.deepEqual(events, ['get-lock', 'begin', 'supersede', 'supersede', 'commit', 'release-lock']);
  const supersede = statements.find((entry) => entry.sql.startsWith('UPDATE business_daily_change_set'));
  assert.deepEqual(supersede.params, ['self-operated-revenue:9401', null, null, '801']);
  assert.equal(statements.some((entry) => /nextId|COALESCE\(MAX/i.test(entry.sql)), false);
  assert.equal(statements.some((entry) => /CREATE TABLE|ALTER TABLE/i.test(entry.sql)), false);
  assert.equal(statements.some((entry) => entry.sql.startsWith('UPDATE biz_channel_cost_monthly')), false);
  assert.equal(statements.some((entry) => entry.sql.startsWith("SELECT DATE_FORMAT(stat_date, '%Y-%m')")), false);
  const refundUpserts = statements.filter((entry) => entry.sql.startsWith('INSERT INTO biz_channel_cost_monthly'));
  assert.equal(refundUpserts.length, 0);
  const orderRefunds = statements
    .filter((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_order'))
    .map((entry) => entry.params[14]);
  assert.deepEqual(orderRefunds, [12.34, 12.34, 12.34]);
});

test('rolls back self-operated import when daily correction invalidation fails', async () => {
  const events = [];
  const connection = {
    beginTransaction: async () => events.push('begin'),
    commit: async () => events.push('commit'),
    rollback: async () => events.push('rollback'),
    execute: async (sql) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.includes('GET_LOCK')) return [[{ acquired: 1 }]];
      if (normalized.includes('RELEASE_LOCK')) {
        events.push('release-lock');
        return [[{ released: 1 }]];
      }
      if (normalized.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return [[
          { COLUMN_NAME: 'stat_date', IS_NULLABLE: 'YES' },
          { COLUMN_NAME: 'channel_source_id' },
          { COLUMN_NAME: 'net_amount_yuan' },
          { COLUMN_NAME: 'order_no', IS_NULLABLE: 'NO' },
          { COLUMN_NAME: 'other_note' },
          { COLUMN_NAME: 'source_row_hash' },
        ]];
      }
      if (normalized.includes('INFORMATION_SCHEMA.STATISTICS')) {
        return [[
          { INDEX_NAME: 'idx_revenue_order_channel_source' },
          { INDEX_NAME: 'uk_revenue_order_source_row_hash' },
          { INDEX_NAME: 'uq_fact_revenue_order_order_no' },
        ]];
      }
      if (normalized.includes('FROM JSON_TABLE') && normalized.includes('HAVING COUNT(*) > 1')) return [[]];
      if (normalized.startsWith('SELECT CAST(order_id AS CHAR) AS order_id')) return [[]];
      if (normalized.startsWith('SELECT channel_id FROM dim_channel')) return [[{ channel_id: 3001 }]];
      if (normalized.startsWith('SELECT department_id FROM dim_department')) return [[]];
      if (normalized.startsWith('INSERT INTO import_batch')) return [{ insertId: 9601 }];
      if (normalized.startsWith('SELECT record_uid, YEAR(stat_date) AS revenue_year')) return [[]];
      if (normalized.startsWith('SELECT record_uid FROM fact_revenue_order')) return [[{
        record_uid: '00000000-0000-4000-8000-000000009601',
      }]];
      if (normalized.startsWith('SELECT CAST(item.item_id AS CHAR)')) return [[]];
      if (normalized.startsWith('INSERT INTO business_daily_dataset_state')) throw new Error('dataset state unavailable');
      return [{ affectedRows: 1 }];
    },
  };

  await assert.rejects(
    persistSelfOperatedRevenue(connection, {
      rows: [{
        stat_date: '2026-07-16', sales_name_raw: null, channel_name_raw: null,
        version_name_raw: null, order_no: 'SO-ROLLBACK-1', customer_name: '回滚测试客户',
        wechat_group_name: null, system_owner_name: null, sales_amount_yuan: 1,
        price_amount_yuan: 1, refund_amount_yuan: 0, order_type: 'self_operated',
        remark: null, other_note: null, source_workbook: 'self.xlsx', source_sheet: '1月',
        source_row_no: 2, source_row_hash: 'd'.repeat(64),
      }],
      summary: {
        totalRows: 1,
        datedRows: 1,
        undatedRows: 0,
        salesAmountYuan: 1,
        refundAmountYuan: 0,
        netAmountYuan: 1,
        staffNames: [],
        sourceNames: [],
      },
    }, { now: Date.parse('2026-07-17T09:00:00+08:00') }),
    /dataset state unavailable/,
  );

  assert.deepEqual(events, ['begin', 'rollback', 'release-lock']);
});

test('append rejects protected customer-workbook and unknown order sources before writes', async () => {
  const cases = [
    {
      source_workbook: 'customers.xlsx',
      source_sheet: '销售回款表明细',
      message: /受保护的客户工作簿/,
    },
    {
      source_workbook: 'unclassified.xlsx',
      source_sheet: '未知导入',
      message: /未授权覆盖的数据来源/,
    },
  ];
  for (const source of cases) {
    const row = appendRevenueRow();
    const connection = appendImportConnection({
      existingOrder: {
        order_id: '9007199254740993',
        record_uid: '00000000-0000-4000-8000-000000009801',
        order_no: row.order_no,
        source_row_hash: 'e'.repeat(64),
        source_workbook: source.source_workbook,
        source_sheet: source.source_sheet,
      },
    });

    await assert.rejects(
      persistSelfOperatedRevenue(connection, parsedAppendRows([row]), {
        replaceExisting: false,
        now: Date.parse('2026-07-17T09:00:00+08:00'),
      }),
      (error) => {
        assert.equal(error.code, 'SELF_OPERATED_ORDER_NO_CONFLICT');
        assert.equal(error.statusCode, 409);
        assert.match(error.message, source.message);
        return true;
      },
    );
    assert.equal(connection.calls.some((call) => call.sql.startsWith('INSERT INTO import_batch')), false);
    assert.equal(connection.calls.some((call) => call.sql.startsWith('INSERT INTO fact_revenue_order')), false);
    assert.equal(connection.calls.some((call) => call.sql.startsWith('UPDATE fact_revenue_order')), false);
    assert.deepEqual(connection.events, ['begin', 'rollback', 'release-lock']);
  }
});

test('append explicitly updates existing self-operated and web-correction rows by locked order id', async () => {
  const allowedSources = [
    { source_workbook: 'previous-self.xlsx', source_sheet: '2月' },
    { source_workbook: 'web-correction', source_sheet: '网页修正' },
  ];
  for (const source of allowedSources) {
    const row = appendRevenueRow({ source_row_hash: 'f'.repeat(64) });
    const connection = appendImportConnection({
      existingOrder: {
        order_id: '9007199254740993',
        record_uid: '00000000-0000-4000-8000-000000009802',
        order_no: row.order_no,
        source_row_hash: 'e'.repeat(64),
        source_workbook: source.source_workbook,
        source_sheet: source.source_sheet,
      },
    });

    const result = await persistSelfOperatedRevenue(connection, parsedAppendRows([row]), {
      replaceExisting: false,
      now: Date.parse('2026-07-17T09:00:00+08:00'),
    });

    assert.equal(result.batchId, '9701');
    const update = connection.calls.find((call) => call.sql.startsWith('UPDATE fact_revenue_order'));
    assert.ok(update);
    assert.equal(update.params[17], 'self.xlsx');
    assert.equal(update.params[18], '1月');
    assert.equal(update.params.at(-1), '9007199254740993');
    assert.equal(connection.calls.some((call) => call.sql.startsWith('INSERT INTO fact_revenue_order')), false);
    const lockRead = connection.calls.find((call) => call.sql.startsWith('SELECT CAST(order_id AS CHAR) AS order_id'));
    assert.match(lockRead.sql, /FOR UPDATE$/);
    assert.deepEqual(connection.events, ['begin', 'commit', 'release-lock']);
  }
});

test('append rejects duplicate workbook order numbers and maps final unique-key races', async () => {
  const duplicateRows = [
    appendRevenueRow(),
    appendRevenueRow({ order_no: 'so-append-1', source_row_no: 3, source_row_hash: 'e'.repeat(64) }),
  ];
  const duplicateConnection = appendImportConnection({ duplicateOrder: 'SO-APPEND-1' });
  await assert.rejects(
    persistSelfOperatedRevenue(duplicateConnection, parsedAppendRows(duplicateRows), {
      replaceExisting: false,
      now: Date.parse('2026-07-17T09:00:00+08:00'),
    }),
    (error) => error.code === 'SELF_OPERATED_ORDER_NO_CONFLICT' && /重复订单号/.test(error.message),
  );
  assert.equal(duplicateConnection.calls.some((call) => call.sql.startsWith('SELECT CAST(order_id AS CHAR)')), false);
  assert.deepEqual(duplicateConnection.events, ['begin', 'rollback', 'release-lock']);

  const raceConnection = appendImportConnection({ failInsert: true });
  await assert.rejects(
    persistSelfOperatedRevenue(raceConnection, parsedAppendRows([appendRevenueRow()]), {
      replaceExisting: false,
      now: Date.parse('2026-07-17T09:00:00+08:00'),
    }),
    (error) => error.code === 'SELF_OPERATED_ORDER_NO_CONFLICT' && /并发冲突/.test(error.message),
  );
  assert.deepEqual(raceConnection.events, ['begin', 'rollback', 'release-lock']);
});
