import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as XLSX from 'xlsx';

import {
  companyRevenueImportCutoff,
  parseCompanyRevenueWorkbook,
  persistCompanyRevenue,
  selectCompanyRevenueMonths,
} from './companyRevenueImport.js';

const workbookPath = process.env.COMPANY_REVENUE_TEST_XLSX;

test('optional order cleanup preserves customer-workbook rows and supersedes every editable order correction', () => {
  const source = fs.readFileSync(new URL('./companyRevenueImport.js', import.meta.url), 'utf8');
  assert.match(source, /DELETE FROM fact_revenue_order[\s\S]*source_sheet IS NULL OR source_sheet <> \?[\s\S]*import_batch_id IS NOT NULL/);
  assert.doesNotMatch(source, /execute\('DELETE FROM fact_revenue_order'\)/);
  assert.match(source, /to_char\(stat_date, 'YYYY'\) AS revenue_year/);
  assert.match(source, /revenue_order: clearOrderDetails[\s\S]*\? \{ all: true \}/);
});

test('company monthly cutoff follows Beijing D-1 month on ordinary, month-start, and year-start days', () => {
  assert.deepEqual(companyRevenueImportCutoff(Date.parse('2026-07-17T09:00:00+08:00')), {
    today: '2026-07-17',
    reportingDate: '2026-07-16',
    reportingMonth: '2026-07',
  });
  assert.deepEqual(companyRevenueImportCutoff(Date.parse('2026-08-01T00:30:00+08:00')), {
    today: '2026-08-01',
    reportingDate: '2026-07-31',
    reportingMonth: '2026-07',
  });
  assert.deepEqual(companyRevenueImportCutoff(Date.parse('2027-01-01T00:30:00+08:00')), {
    today: '2027-01-01',
    reportingDate: '2026-12-31',
    reportingMonth: '2026-12',
  });
});

test('rejects monthly D0 or future actuals before opening a transaction', async () => {
  let beginCalls = 0;
  const connection = {
    beginTransaction: async () => { beginCalls += 1; },
  };
  const parsedFor = (yearMonth) => ({
    facts: [{ year_month: yearMonth }],
    summary: {},
  });
  const cases = [
    ['2026-08', '2026-07-17T09:00:00+08:00'],
    ['2026-08', '2026-08-01T00:30:00+08:00'],
    ['2027-01', '2027-01-01T00:30:00+08:00'],
  ];

  for (const [yearMonth, now] of cases) {
    await assert.rejects(
      persistCompanyRevenue(connection, parsedFor(yearMonth), { now: Date.parse(now) }),
      /公司月度收入包含超前实际月份/,
    );
  }
  assert.equal(beginCalls, 0);
});

test('parses only the January-June detail sheet and its primary channel columns', { skip: !workbookPath }, () => {
  const parsed = parseCompanyRevenueWorkbook(fs.readFileSync(workbookPath), 'company.xlsx');
  assert.deepEqual(parsed.summary.months, ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06']);
  assert.equal(parsed.summary.totalRows, 6);
  // 每月净额与工作簿「实际营收」列逐月一致。
  assert.equal(parsed.summary.netAmountYuan, 16186898.5);

  const januaryTotal = parsed.facts.find((row) => row.year_month === '2026-01' && row.record_level === 'total');
  assert.equal(januaryTotal.gross_amount_yuan, 4318127);
  // 玺承退款 620800 + 直营退款 2093；净额 3695234 即「实际营收」。
  assert.equal(januaryTotal.refund_amount_yuan, 622893);
  const aprilTotal = parsed.facts.find((row) => row.year_month === '2026-04' && row.record_level === 'total');
  assert.equal(aprilTotal.gross_amount_yuan, 2295804);
  assert.equal(aprilTotal.refund_amount_yuan, 117152.5);
  const juneChannels = parsed.facts.filter((row) => row.year_month === '2026-06' && row.record_level === 'channel');
  assert.deepEqual(juneChannels.map((row) => row.channel_key), ['online', 'agent', 'south', 'east']);
  assert.equal(juneChannels.find((row) => row.channel_key === 'agent').gross_amount_yuan, 1142511);
  assert.equal(juneChannels.find((row) => row.channel_key === 'south').gross_amount_yuan, 478333);
  assert.equal(juneChannels.find((row) => row.channel_key === 'east').gross_amount_yuan, 136600);
  const mayAgent = parsed.facts.find((row) => row.year_month === '2026-05' && row.channel_key === 'agent');
  assert.equal(mayAgent.gross_amount_yuan, 1292827);
  assert.equal(mayAgent.refund_amount_yuan, 11800);
  const special = parsed.facts.find((row) => row.year_month === '2026-05' && row.record_level === 'structure');
  assert.equal(special.source_name_raw, '特殊渠道');
  assert.equal(special.gross_amount_yuan, 1000000);
  assert.equal(special.channel_key, null);
  // 玺承按结构行落库，含自身退款；1 月渠道行与结构行之和等于合同签约金额。
  const xicheng = parsed.facts.find((row) => row.year_month === '2026-01' && row.record_level === 'structure');
  assert.equal(xicheng.source_name_raw, '玺承');
  assert.equal(xicheng.gross_amount_yuan, 2860400);
  assert.equal(xicheng.refund_amount_yuan, 620800);
  assert.equal(xicheng.channel_key, null);
  const januaryChannelGross = parsed.facts
    .filter((row) => row.year_month === '2026-01' && row.record_level === 'channel')
    .reduce((sum, row) => sum + row.gross_amount_yuan, 0);
  assert.equal(januaryChannelGross + xicheng.gross_amount_yuan, januaryTotal.gross_amount_yuan);
  // 2-3 月只有玺承退款没有玺承收入，不生成结构行，退款仍计入月度总额。
  assert.equal(parsed.facts.some((row) => row.year_month === '2026-02' && row.record_level === 'structure'), false);
  assert.equal(parsed.facts.find((row) => row.year_month === '2026-02' && row.record_level === 'total').refund_amount_yuan, 237000);
  assert.ok(parsed.facts.every((row) => row.source_sheet === '福客2026年1-6月业绩'));
  assert.ok(parsed.facts.every((row) => !['source', 'adjustment'].includes(row.record_level)));
});

test('parses extended company revenue sheets with offline and Nantang refunds', () => {
  const sheetName = '福客2026年1-7月业绩';
  const rows = [
    ['GMV值（不含退款）', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ' 实际营收 '],
    ['日期', ' 合同签约金额（含税） ', ' 玺承 ', '直营', '代理', '其中代理：犀牛', '其中代理：云栖', '其中代理：其他', '线下直营', '其中线下：华南', '其中线下：华东', '南棠渠道', '特殊渠道', ' 玺承退款 ', ' 直营退款 ', ' 代理退款 ', ' 线下直营退款 ', ' 南棠退款 ', ' 实际营收 '],
    ['7/3/26', 5296147, '', 1340397, 2806550, 1078040, 358000, 1370510, 428400, 328600, 99800, 720800, '', -19900, -118977.79, -47658, -16459, -156400, 4936752.21],
  ];
  const workbook = { SheetNames: [sheetName], Sheets: { [sheetName]: XLSX.utils.aoa_to_sheet(rows) } };
  const parsed = parseCompanyRevenueWorkbook(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'company-july.xlsx');

  assert.deepEqual(parsed.summary.months, ['2026-07']);
  assert.equal(parsed.summary.netAmountYuan, 4936752.21);
  assert.equal(parsed.summary.refundAmountYuan, 359394.79);
  assert.ok(parsed.facts.every((row) => row.source_sheet === sheetName));
  const total = parsed.facts.find((row) => row.record_level === 'total');
  assert.equal(total.gross_amount_yuan, 5296147);
  assert.equal(total.refund_amount_yuan, 359394.79);
  const agent = parsed.facts.find((row) => row.channel_key === 'agent');
  assert.equal(agent.gross_amount_yuan, 3527350);
  assert.equal(agent.refund_amount_yuan, 204058);
  const south = parsed.facts.find((row) => row.channel_key === 'south');
  assert.equal(south.refund_amount_yuan, 12624.71);
  const east = parsed.facts.find((row) => row.channel_key === 'east');
  assert.equal(east.refund_amount_yuan, 3834.29);
});

test('selects a month subset and leaves the remaining workbook months out of the import', { skip: !workbookPath }, () => {
  const workbook = parseCompanyRevenueWorkbook(fs.readFileSync(workbookPath), 'company.xlsx');
  const parsed = selectCompanyRevenueMonths(workbook, ['2026-01', '2026-02', '2026-03']);
  assert.deepEqual(parsed.summary.months, ['2026-01', '2026-02', '2026-03']);
  assert.equal(parsed.summary.netAmountYuan, 6845837);
  assert.ok(parsed.facts.every((row) => row.year_month <= '2026-03'));
  assert.throws(() => selectCompanyRevenueMonths(workbook, ['2026-09']), /工作簿缺少指定月份：2026-09/);
});

test('refuses a month carrying both 玺承 and 特殊渠道 structure amounts', () => {
  const row = [];
  row[0] = new Date(Date.UTC(2026, 0, 1));
  row[1] = 1000;
  row[2] = 400;
  row[3] = 600;
  row[12] = 300;
  row[16] = 1000;
  const sheet = XLSX.utils.aoa_to_sheet([['GMV值（不含退款）'], ['日期'], row]);
  const workbook = { SheetNames: ['福客2026年1-6月业绩'], Sheets: { '福客2026年1-6月业绩': sheet } };
  assert.throws(
    () => parseCompanyRevenueWorkbook(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), 'company.xlsx'),
    /2026-01 同时存在「玺承」和「特殊渠道」结构金额/,
  );
});

test('replaces only the months present in the import instead of the whole detail sheet', () => {
  const source = fs.readFileSync(new URL('./companyRevenueImport.js', import.meta.url), 'utf8');
  assert.match(source, /DELETE FROM fact_revenue_channel_monthly WHERE year_month IN/);
  assert.doesNotMatch(source, /DELETE FROM fact_revenue_channel_monthly WHERE source_sheet/);
});

test('uses database auto-increment IDs for company revenue channels and import batches', async () => {
  const statements = [];
  const events = [];
  let nextChannelId = 3101;
  const connection = {
    beginTransaction: async () => events.push('begin'),
    commit: async () => events.push('commit'),
    rollback: async () => events.push('rollback'),
    execute: async (sql, params = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push({ sql: normalized, params });
      if (normalized.includes('GET_LOCK')) return [[{ acquired: 1 }]];
      if (normalized.includes('RELEASE_LOCK')) return [[{ released: 1 }]];
      if (normalized.startsWith('SELECT channel_id FROM dim_channel')) return [[]];
      if (normalized.startsWith('SELECT DISTINCT LEFT(year_month, 4)')) return [[]];
      if (normalized.startsWith('INSERT INTO dim_channel')) return [{ insertId: nextChannelId++ }];
      if (normalized.startsWith('INSERT INTO import_batch')) return [{ insertId: 9201 }];
      if (normalized.startsWith('SELECT CAST(item.item_id AS TEXT)')) {
        return [[{ item_id: 7001, change_set_id: 701 }]];
      }
      if (normalized.startsWith('INSERT INTO business_daily_dataset_state')) events.push('supersede');
      return [{ affectedRows: 1 }];
    },
  };
  const base = {
    year_month: '2026-04',
    source_workbook: 'company.xlsx',
    source_sheet: '福客2026年1-6月业绩',
    source_row_no: 3,
  };
  const parsed = {
    facts: [
      { ...base, record_level: 'total', channel_key: null, source_name_raw: null, gross_amount_yuan: 100000, refund_amount_yuan: 1000, source_row_hash: 'a'.repeat(64) },
      { ...base, record_level: 'channel', channel_key: 'online', source_name_raw: '直营', gross_amount_yuan: 100000, refund_amount_yuan: 1000, source_row_hash: 'b'.repeat(64) },
    ],
    summary: { months: ['2026-04'], totalRows: 1, factRows: 2, netAmountYuan: 99000, refundAmountYuan: 1000 },
  };

  const result = await persistCompanyRevenue(connection, parsed, {
    now: Date.parse('2026-07-17T09:00:00+08:00'),
  });

  assert.equal(result.batchId, '9201');
  assert.equal(result.importedRows, 2);
  assert.deepEqual(events, ['begin', 'supersede', 'supersede', 'commit']);
  const supersede = statements.find((entry) => entry.sql.startsWith('UPDATE business_daily_change_set'));
  assert.deepEqual(supersede.params, ['company-revenue-monthly:9201', null, null, '701']);
  const datasetStates = statements.filter((entry) => entry.sql.startsWith('INSERT INTO business_daily_dataset_state'));
  assert.deepEqual(datasetStates.map((entry) => entry.params), [
    ['revenue_daily', 'business'],
    ['revenue_order', 'business'],
  ]);
  assert.equal(statements.some((entry) => entry.sql === 'DELETE FROM fact_revenue_order'), false);
  assert.equal(statements.some((entry) => entry.sql === "DELETE FROM import_batch WHERE module = 'self-operated-revenue'"), false);
  assert.equal(statements.some((entry) => /nextId|COALESCE\(MAX/i.test(entry.sql)), false);
  const channelInsert = statements.find((entry) => entry.sql.startsWith('INSERT INTO dim_channel'));
  assert.doesNotMatch(channelInsert.sql, /\(channel_id,/);
  // PG 通过 RETURNING 回填 insertId；冲突时需 DO UPDATE（而非 DO NOTHING）才会返回既有 channel_id。
  assert.match(channelInsert.sql, /ON CONFLICT \(channel_key\) DO UPDATE SET/);
  const batchInsert = statements.find((entry) => entry.sql.startsWith('INSERT INTO import_batch'));
  assert.doesNotMatch(batchInsert.sql, /\(batch_id,/);
  const channelFact = statements.filter((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_channel_monthly'))[1];
  assert.equal(channelFact.params[2], '3101');
  assert.equal(channelFact.params[9], '9201');
  assert.match(channelFact.sql, /source_workbook = EXCLUDED\.source_workbook/);
  assert.match(channelFact.sql, /source_row_hash = EXCLUDED\.source_row_hash/);
  const refundUpserts = statements.filter((entry) => entry.sql.startsWith('INSERT INTO biz_channel_cost_monthly'));
  assert.equal(refundUpserts.length, 0);
  assert.equal(channelFact.params[5], 1000);
});

test('keeps imported refunds in monthly revenue facts without overwriting manual cost refunds', async () => {
  const statements = [];
  const channelIds = [4101, 4102, 4103, 4104];
  const connection = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    execute: async (sql, params = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push({ sql: normalized, params });
      if (normalized.includes('GET_LOCK')) return [[{ acquired: 1 }]];
      if (normalized.includes('RELEASE_LOCK')) return [[{ released: 1 }]];
      if (normalized.startsWith('SELECT channel_id FROM dim_channel')) return [[{ channel_id: channelIds.shift() }]];
      if (normalized.startsWith('SELECT DISTINCT LEFT(year_month, 4)')) return [[]];
      if (normalized.startsWith('INSERT INTO import_batch')) return [{ insertId: 9301 }];
      if (normalized.startsWith('SELECT CAST(item.item_id AS TEXT)')) return [[]];
      return [{ affectedRows: 1 }];
    },
  };
  const facts = [];
  for (const [month, useRefundWeights] of [['2026-05', true], ['2026-06', false]]) {
    facts.push({ year_month: month, record_level: 'total', channel_key: null, refund_amount_yuan: 10.01, gross_amount_yuan: 100, source_workbook: 'company.xlsx' });
    ['online', 'agent', 'south', 'east'].forEach((channelKey, index) => facts.push({
      year_month: month,
      record_level: 'channel',
      channel_key: channelKey,
      refund_amount_yuan: useRefundWeights ? index + 1 : 0,
      gross_amount_yuan: index + 1,
      source_workbook: 'company.xlsx',
    }));
  }

  await persistCompanyRevenue(connection, {
    facts,
    summary: { months: ['2026-05', '2026-06'], totalRows: 2, factRows: facts.length, netAmountYuan: 0, refundAmountYuan: 20.02 },
  }, {
    now: Date.parse('2026-07-17T09:00:00+08:00'),
  });

  const factRefunds = statements
    .filter((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_channel_monthly'))
    .map((entry) => entry.params[5]);
  assert.deepEqual(factRefunds, facts.map((row) => row.refund_amount_yuan));
  assert.equal(statements.some((entry) => entry.sql.startsWith('INSERT INTO biz_channel_cost_monthly')), false);
  assert.equal(statements.some((entry) => /UPDATE biz_channel_cost_monthly/.test(entry.sql)), false);
});

test('empty company revenue import is rejected before lock, transaction, or deletes', async () => {
  let touched = false;
  const connection = {
    async execute() { touched = true; throw new Error('database must not be touched'); },
    async beginTransaction() { touched = true; },
  };
  await assert.rejects(
    persistCompanyRevenue(connection, { facts: [], summary: {} }),
    (error) => error.code === 'EMPTY_COMPANY_REVENUE_IMPORT' && error.statusCode === 400,
  );
  assert.equal(touched, false);
});

test('rolls back company revenue import when daily correction invalidation fails', async () => {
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
      if (normalized.startsWith('SELECT channel_id FROM dim_channel')) return [[{ channel_id: 1 }]];
      if (normalized.startsWith('SELECT DISTINCT LEFT(year_month, 4)')) return [[]];
      if (normalized.startsWith('INSERT INTO import_batch')) return [{ insertId: 9501 }];
      if (normalized.startsWith('SELECT CAST(item.item_id AS TEXT)')) return [[]];
      if (normalized.startsWith('INSERT INTO business_daily_dataset_state')) throw new Error('dataset state unavailable');
      return [{ affectedRows: 1 }];
    },
  };

  await assert.rejects(
    persistCompanyRevenue(connection, {
      facts: [{
        year_month: '2026-06',
        record_level: 'total',
        channel_key: null,
        source_name_raw: null,
        gross_amount_yuan: 100,
        refund_amount_yuan: 0,
        source_workbook: 'company.xlsx',
        source_sheet: '福客2026年1-6月业绩',
        source_row_no: 3,
        source_row_hash: 'a'.repeat(64),
      }],
      summary: {},
    }, { now: Date.parse('2026-07-17T09:00:00+08:00') }),
    /dataset state unavailable/,
  );

  assert.deepEqual(events, ['begin', 'rollback', 'release-lock']);
});
