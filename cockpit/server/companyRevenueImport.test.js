import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  companyRevenueImportCutoff,
  parseCompanyRevenueWorkbook,
  persistCompanyRevenue,
} from './companyRevenueImport.js';

const workbookPath = process.env.COMPANY_REVENUE_TEST_XLSX;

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

test('parses only the April-June detail sheet and its primary channel columns', { skip: !workbookPath }, () => {
  const parsed = parseCompanyRevenueWorkbook(fs.readFileSync(workbookPath), 'company.xlsx');
  assert.deepEqual(parsed.summary.months, ['2026-04', '2026-05', '2026-06']);
  assert.equal(parsed.summary.totalRows, 3);
  assert.equal(parsed.summary.factRows, 13);
  assert.equal(parsed.summary.netAmountYuan, 9541407.5);
  assert.equal(parsed.summary.refundAmountYuan, 170306.5);

  const aprilTotal = parsed.facts.find((row) => row.year_month === '2026-04' && row.record_level === 'total');
  assert.equal(aprilTotal.gross_amount_yuan, 2295804);
  assert.equal(aprilTotal.refund_amount_yuan, 32106.5);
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
  assert.ok(parsed.facts.every((row) => row.source_sheet === '福客2026年4-6月业绩'));
  assert.ok(parsed.facts.every((row) => !['source', 'adjustment'].includes(row.record_level)));
});

test('uses database auto-increment IDs for company revenue channels and import batches', async () => {
  const statements = [];
  let nextChannelId = 3101;
  const connection = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    execute: async (sql, params = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push({ sql: normalized, params });
      if (normalized.includes('GET_LOCK')) return [[{ acquired: 1 }]];
      if (normalized.includes('RELEASE_LOCK')) return [[{ released: 1 }]];
      if (normalized.startsWith('SELECT channel_id FROM dim_channel')) return [[]];
      if (normalized.startsWith('INSERT INTO dim_channel')) return [{ insertId: nextChannelId++ }];
      if (normalized.startsWith('INSERT INTO import_batch')) return [{ insertId: 9201 }];
      return [{ affectedRows: 1 }];
    },
  };
  const base = {
    year_month: '2026-04',
    source_workbook: 'company.xlsx',
    source_sheet: '福客2026年4-6月业绩',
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
  assert.equal(statements.some((entry) => entry.sql === 'DELETE FROM fact_revenue_order'), false);
  assert.equal(statements.some((entry) => entry.sql === "DELETE FROM import_batch WHERE module = 'self-operated-revenue'"), false);
  assert.equal(statements.some((entry) => /nextId|COALESCE\(MAX/i.test(entry.sql)), false);
  const channelInsert = statements.find((entry) => entry.sql.startsWith('INSERT INTO dim_channel'));
  assert.doesNotMatch(channelInsert.sql, /\(channel_id,/);
  assert.match(channelInsert.sql, /LAST_INSERT_ID\(channel_id\)/);
  const batchInsert = statements.find((entry) => entry.sql.startsWith('INSERT INTO import_batch'));
  assert.doesNotMatch(batchInsert.sql, /\(batch_id,/);
  const channelFact = statements.filter((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_channel_monthly'))[1];
  assert.equal(channelFact.params[2], '3101');
  assert.equal(channelFact.params[9], '9201');
  assert.match(channelFact.sql, /source_workbook = VALUES\(source_workbook\)/);
  assert.match(channelFact.sql, /source_row_hash = VALUES\(source_row_hash\)/);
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
      if (normalized.startsWith('INSERT INTO import_batch')) return [{ insertId: 9301 }];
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
