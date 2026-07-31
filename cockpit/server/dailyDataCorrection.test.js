import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  DAILY_DATASETS,
  cleanupExpiredDailyDataCorrections,
  getPendingCorrectionImpact,
  supersedeCorrectionsForDatasets,
} from './dailyDataCorrection.js';
import { isCustomerWorkbookRevenueOrder } from '../src/lib/businessDataProtection.js';

test('customer-workbook identity matches SQL NULL semantics exactly', () => {
  assert.equal(isCustomerWorkbookRevenueOrder('销售回款表明细', null), true);
  assert.equal(isCustomerWorkbookRevenueOrder('销售回款表明细', undefined), true);
  assert.equal(isCustomerWorkbookRevenueOrder('销售回款表明细', ''), false);
  assert.equal(isCustomerWorkbookRevenueOrder('销售回款表明细', '9007199254740993'), false);
});

test('five editable daily datasets expose stable keys, dates, and protected source rules', () => {
  // 开户日报不再可订正：手工开户下线后该表只剩平台同步行，逐日重建会覆盖任何人工改动。
  assert.deepEqual(Object.keys(DAILY_DATASETS), [
    'revenue_daily',
    'revenue_order',
    'version_sales_daily',
    'renewal_daily',
    'delivery_order',
  ]);
  assert.equal(DAILY_DATASETS.opening_daily, undefined);
  assert.equal(DAILY_DATASETS.revenue_daily.dateColumn, 'stat_date');
  assert.equal(DAILY_DATASETS.delivery_order.dateColumn, 'delivery_date');
  assert.match(DAILY_DATASETS.revenue_order.rowPredicate, /customer_workbook/);
  assert.match(DAILY_DATASETS.revenue_order.rowPredicate, /import_batch_id IS NOT NULL/);
  assert.equal(DAILY_DATASETS.delivery_order.naturalKey.includes('delivery_order_code'), true);
});
test('pending impact reports only unsuperseded, unreverted manual correction batches', async () => {
  const connection = {
    async execute(sql, params) {
      if (/FROM business_daily_dataset_state/.test(sql)) {
        return [[{ generation: params[0] === 'delivery_order' ? '5' : '8' }]];
      }
      assert.match(sql, /FROM business_daily_change_set/);
      assert.match(sql, /manual_batch/);
      assert.match(sql, /item\.superseded_at IS NULL/);
      assert.deepEqual(params, ['delivery_order', 'revenue_daily']);
      return [[
        { change_set_id: '11', dataset_key: 'delivery_order', record_date: '2026-07-19', change_count: 2 },
        { change_set_id: '12', dataset_key: 'revenue_daily', record_date: '2026-07-20', change_count: 1 },
      ]];
    },
  };
  const impact = await getPendingCorrectionImpact(connection, {
    datasets: ['revenue_daily', 'delivery_order', 'revenue_daily'],
  });
  assert.deepEqual({
    batchCount: impact.batchCount,
    changeCount: impact.changeCount,
    dates: impact.dates,
    datasets: impact.datasets,
    generations: impact.generations,
  }, {
    batchCount: 2,
    changeCount: 3,
    dates: ['2026-07-19', '2026-07-20'],
    datasets: ['delivery_order', 'revenue_daily'],
    generations: { delivery_order: '5', revenue_daily: '8' },
  });
  assert.match(impact.confirmationToken, /^[0-9a-f]{64}$/);
});

test('30-day cleanup expires previews, purges row payloads, and retains only audit summaries', async () => {
  const calls = [];
  const affected = [2, 1, 4, 1, 3];
  const connection = {
    async execute(sql, params = []) {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      if (/GET_LOCK/.test(sql)) return [[{ acquired: 1 }]];
      if (/RELEASE_LOCK/.test(sql)) return [[{ released: 1 }]];
      return [{ affectedRows: affected.shift() }];
    },
    async beginTransaction() { calls.push({ sql: 'BEGIN', params: [] }); },
    async commit() { calls.push({ sql: 'COMMIT', params: [] }); },
    async rollback() { throw new Error('cleanup should not roll back'); },
    async end() { calls.push({ sql: 'END', params: [] }); },
  };
  const result = await cleanupExpiredDailyDataCorrections({
    now: new Date('2026-08-20T00:00:00.000Z'),
    connectionFactory: async () => connection,
  });
  assert.deepEqual(result, {
    ok: true,
    skipped: false,
    expiredRequestCount: 2,
    purgedRequestCount: 1,
    purgedItemCount: 4,
    purgedChangeSetCount: 1,
    deletedRequestCount: 3,
  });
  const requestPurge = calls.find((call) => /UPDATE business_daily_change_request request_row/.test(call.sql));
  // Postgres 无多表 UPDATE...JOIN；必须是 UPDATE...FROM 形态（曾回归为 JOIN 导致清理任务运行期报错）。
  assert.match(requestPurge.sql, /SET payload_json = NULL[\s\S]*FROM business_daily_change_set cs WHERE/);
  assert.doesNotMatch(requestPurge.sql, /change_request request_row\s+JOIN/);
  const itemPurge = calls.find((call) => /UPDATE business_daily_change_item item/.test(call.sql));
  assert.match(itemPurge.sql, /SET before_json = NULL, after_json = NULL[\s\S]*FROM business_daily_change_set cs/);
  const setPurge = calls.find((call) => /UPDATE business_daily_change_set SET payload_purged_at/.test(call.sql));
  assert.match(setPurge.sql, /reason = '修改原因已按30天保留策略清除'/);
  assert.ok(calls.findIndex((call) => call.sql === 'COMMIT') < calls.findIndex((call) => /RELEASE_LOCK/.test(call.sql)));
});

test('superseding corrections stays inside the caller transaction and advances each dataset generation', async () => {
  const calls = [];
  const connection = {
    async execute(sql, params) {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
      if (/SELECT CAST\(item\.item_id AS TEXT\)/.test(sql)) {
        assert.match(sql, /manual_batch/);
        return [[
          { item_id: '401', change_set_id: '41' },
          { item_id: '402', change_set_id: '42' },
          { item_id: '403', change_set_id: '42' },
        ]];
      }
      if (/UPDATE business_daily_change_item/.test(sql)) return [{ affectedRows: 3 }];
      if (/UPDATE business_daily_change_set/.test(sql)) return [{ affectedRows: 2 }];
      if (/INSERT INTO business_daily_dataset_state/.test(sql)) return [{ affectedRows: 1 }];
      return [[]];
    },
  };
  const result = await supersedeCorrectionsForDatasets(connection, {
    datasets: ['delivery_order', 'revenue_daily'],
    source: 'full_excel_import',
    actorUserId: '7',
    auditId: '88',
  });
  assert.deepEqual(result, {
    supersededBatchCount: 2,
    supersededItemCount: 3,
    datasets: ['delivery_order', 'revenue_daily'],
  });
  assert.equal(calls.filter((call) => /INSERT INTO business_daily_dataset_state/.test(call.sql)).length, 2);
  assert.equal(calls.filter((call) => /UPDATE business_daily_record_head h/.test(call.sql)).length, 2);
  assert.equal(calls.every((call) => !/UPDATE business_daily_record_head h/.test(call.sql)
    || /current_hash = NULL/.test(call.sql)), true);
  assert.equal(calls.some((call) => /COMMIT|ROLLBACK|pg_advisory_unlock/.test(call.sql)), false);
});

test('specialized import supersession can target one year without covering unrelated corrections', async () => {
  const calls = [];
  const januaryUid = '00000000-0000-4000-8000-000000000101';
  const connection = {
    async execute(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      calls.push({ sql: normalized, params });
      if (/SELECT CAST\(item\.item_id AS TEXT\)/.test(sql)) {
        assert.match(normalized, /item\.record_date >= \? AND item\.record_date < \?/);
        assert.match(normalized, /item\.before_json ->> 'stat_date'/);
        assert.deepEqual(params, [
          'revenue_order',
          '2026-01-01', '2027-01-01',
          '2026-01-01', '2027-01-01',
        ]);
        return [[{
          item_id: '501', change_set_id: '51', dataset_key: 'revenue_order', record_uid: januaryUid,
        }]];
      }
      if (/UPDATE business_daily_change_item/.test(sql)) return [{ affectedRows: 1 }];
      if (/UPDATE business_daily_change_set/.test(sql)) return [{ affectedRows: 1 }];
      if (/UPDATE business_daily_record_head h/.test(sql)) return [{ affectedRows: 1 }];
      if (/INSERT INTO business_daily_dataset_state/.test(sql)) return [{ affectedRows: 1 }];
      throw new Error(`unexpected query: ${sql}`);
    },
  };
  const result = await supersedeCorrectionsForDatasets(connection, {
    datasets: ['revenue_order'], source: 'company-revenue-monthly:77', actorUserId: null,
    coverageByDataset: { revenue_order: { years: ['2026'] } },
  });
  assert.equal(result.supersededItemCount, 1);
  const headUpdate = calls.find((call) => /UPDATE business_daily_record_head h/.test(call.sql));
  assert.match(headUpdate.sql, /h\.record_uid IN \(\?\)/);
  assert.deepEqual(headUpdate.params, ['revenue_order', 'business', januaryUid]);
});

test('range clear supersession can target one inclusive business-date range', async () => {
  const calls = [];
  const recordUid = '00000000-0000-4000-8000-000000000102';
  const connection = {
    async execute(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      calls.push({ sql: normalized, params });
      if (/SELECT CAST\(item\.item_id AS TEXT\)/.test(sql)) {
        assert.match(normalized, /item\.record_date >= \? AND item\.record_date < \?/);
        assert.match(normalized, /item\.before_json ->> 'delivery_date'/);
        assert.deepEqual(params, [
          'delivery_order',
          '2026-07-01', '2026-07-16',
          '2026-07-01', '2026-07-16',
        ]);
        return [[{
          item_id: '502', change_set_id: '52', dataset_key: 'delivery_order', record_uid: recordUid,
        }]];
      }
      if (/UPDATE business_daily_change_item/.test(sql)) return [{ affectedRows: 1 }];
      if (/UPDATE business_daily_change_set/.test(sql)) return [{ affectedRows: 1 }];
      if (/UPDATE business_daily_record_head h/.test(sql)) return [{ affectedRows: 1 }];
      if (/INSERT INTO business_daily_dataset_state/.test(sql)) return [{ affectedRows: 1 }];
      throw new Error(`unexpected query: ${sql}`);
    },
  };
  const result = await supersedeCorrectionsForDatasets(connection, {
    datasets: ['delivery_order'], source: 'admin_range_clear', actorUserId: '9',
    coverageByDataset: {
      delivery_order: {
        dateRanges: [{ startDate: '2026-07-01', endExclusive: '2026-07-16' }],
      },
    },
  });
  assert.equal(result.supersededItemCount, 1);
  const headUpdate = calls.find((call) => /UPDATE business_daily_record_head h/.test(call.sql));
  assert.deepEqual(headUpdate.params, ['delivery_order', 'business', recordUid]);
});
