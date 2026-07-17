import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  parseSelfOperatedRevenueWorkbook,
  persistSelfOperatedRevenue,
  selfOperatedRevenueImportCutoff,
} from './selfOperatedRevenueImport.js';

const workbookPath = process.env.SELF_OPERATED_REVENUE_TEST_XLSX;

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
          { COLUMN_NAME: 'other_note' },
          { COLUMN_NAME: 'source_row_hash' },
        ]];
      }
      if (normalized.includes("TABLE_NAME = 'fact_revenue_order'") && normalized.includes('INFORMATION_SCHEMA.STATISTICS')) {
        return [[
          { INDEX_NAME: 'idx_revenue_order_channel_source' },
          { INDEX_NAME: 'uk_revenue_order_source_row_hash' },
        ]];
      }
      if (normalized.startsWith('SELECT channel_id FROM dim_channel')) return [[{ channel_id: 3001 }]];
      if (normalized.startsWith('SELECT department_id FROM dim_department')) return [[{ department_id: 2001 }]];
      if (normalized.startsWith('INSERT INTO import_batch')) return [{ insertId: 9401 }];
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
  assert.deepEqual(events, ['get-lock', 'begin', 'commit', 'release-lock']);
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
