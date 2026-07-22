import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  DAILY_DATASETS,
  canonicalDailyDataHash,
  cleanupExpiredDailyDataCorrections,
  dailyDataDateBounds,
  getDailyDataCalendar,
  getPendingCorrectionImpact,
  listDailyDataRows,
  listDailyDataHistory,
  normalizeDailyDataValues,
  parseIfMatchVersion,
  previewDailyDataCorrection,
  summarizeDailyDataAmountImpact,
  supersedeCorrectionsForDatasets,
} from './dailyDataCorrection.js';
import { isCustomerWorkbookRevenueOrder } from '../src/lib/businessDataProtection.js';

const NOW = new Date('2026-07-20T02:00:00.000Z');

test('customer-workbook identity matches SQL NULL semantics exactly', () => {
  assert.equal(isCustomerWorkbookRevenueOrder('销售回款表明细', null), true);
  assert.equal(isCustomerWorkbookRevenueOrder('销售回款表明细', undefined), true);
  assert.equal(isCustomerWorkbookRevenueOrder('销售回款表明细', ''), false);
  assert.equal(isCustomerWorkbookRevenueOrder('销售回款表明细', '9007199254740993'), false);
});

test('six editable daily datasets expose stable keys, dates, and protected source rules', () => {
  assert.deepEqual(Object.keys(DAILY_DATASETS), [
    'revenue_daily',
    'revenue_order',
    'opening_daily',
    'version_sales_daily',
    'renewal_daily',
    'delivery_order',
  ]);
  assert.equal(DAILY_DATASETS.revenue_daily.dateColumn, 'stat_date');
  assert.equal(DAILY_DATASETS.delivery_order.dateColumn, 'delivery_date');
  assert.match(DAILY_DATASETS.opening_daily.rowPredicate, /external_compute_new_customer/);
  assert.match(DAILY_DATASETS.revenue_order.rowPredicate, /customer_workbook/);
  assert.match(DAILY_DATASETS.revenue_order.rowPredicate, /import_batch_id IS NOT NULL/);
  assert.equal(DAILY_DATASETS.delivery_order.naturalKey.includes('delivery_order_code'), true);
});

test('daily date bounds use the Beijing calendar and never permit future writes', () => {
  assert.deepEqual(dailyDataDateBounds(NOW), {
    today: '2026-07-20',
    tomorrowExclusive: '2026-07-21',
  });
  assert.equal(
    normalizeDailyDataValues('opening_daily', {
      stat_date: '2026-07-20',
      channel_key: null,
      staff_code: null,
      opening_count: 3,
      opening_metric_type: 'business',
    }, { now: NOW }).stat_date,
    '2026-07-20',
  );
  assert.throws(() => normalizeDailyDataValues('opening_daily', {
    stat_date: '2026-07-21',
    opening_count: 1,
    opening_metric_type: 'business',
  }, { now: NOW }), (error) => error.code === 'DAILY_DATA_FUTURE_DATE');
  assert.throws(() => normalizeDailyDataValues('opening_daily', {
    stat_date: '2026-13-40',
    opening_count: 1,
    opening_metric_type: 'business',
  }, { now: NOW }), (error) => error.code === 'DAILY_DATA_FIELD_INVALID');
});

test('opening compute slice and customer-workbook revenue are fail-closed for correction writes', () => {
  assert.throws(() => normalizeDailyDataValues('opening_daily', {
    stat_date: '2026-07-20',
    opening_count: 1,
    opening_metric_type: 'external_compute_new_customer',
  }, { now: NOW }), (error) => error.code === 'DAILY_DATA_PROTECTED_SOURCE');
  assert.throws(() => normalizeDailyDataValues('opening_daily', {
    stat_date: '2026-07-20', opening_count: 1,
    opening_metric_type: 'ＥＸＴＥＲＮＡＬ＿ＣＯＭＰＵＴＥ＿ＮＥＷ＿ＣＵＳＴＯＭＥＲ',
  }, { now: NOW }), (error) => error.code === 'DAILY_DATA_PROTECTED_SOURCE');
  assert.throws(() => normalizeDailyDataValues('revenue_order', {
    stat_date: '2026-07-20',
    order_no: 'CW-1',
    sales_amount_yuan: '1.00',
    price_amount_yuan: '1.00',
    refund_amount_yuan: '0.00',
    order_type: 'new',
    source_sheet: '销售回款表明细',
  }, { now: NOW }), (error) => error.code === 'DAILY_DATA_PROTECTED_SOURCE');
  assert.doesNotThrow(() => normalizeDailyDataValues('revenue_order', {
    stat_date: '2026-07-20',
    order_no: 'JUNE-BATCH-1',
    sales_amount_yuan: '1.00',
    price_amount_yuan: '1.00',
    refund_amount_yuan: '0.00',
    order_type: 'new',
    source_sheet: '销售回款表明细',
    import_batch_id: '9007199254740993',
  }, { now: NOW }));
  assert.throws(() => normalizeDailyDataValues('revenue_daily', {
    stat_date: '2026-07-20',
    order_type: 'manual_department',
    recovered_amount_yuan: '1.00',
    actual_opening_count: 0,
    order_count: 0,
  }, { now: NOW }), (error) => error.code === 'DAILY_DATA_PROTECTED_SOURCE');
  assert.throws(() => normalizeDailyDataValues('revenue_daily', {
    stat_date: '2026-07-20', order_type: 'MANUAL_DEPARTMENT', recovered_amount_yuan: '1.00',
    actual_opening_count: 0, order_count: 0,
  }, { now: NOW }), (error) => error.code === 'DAILY_DATA_PROTECTED_SOURCE');
});

test('revenue order APIs never expose or accept server-only source fields', async () => {
  const listConnection = {
    async execute(sql) {
      if (/FROM fact_revenue_order t/.test(sql)) {
        assert.match(sql, /cs\.kind IN \('manual_insert', 'manual_update', 'manual_delete', 'manual_batch'\)/);
        return [[{
        _primary_key: '9007199254740993', _record_uid: '00000000-0000-4000-8000-000000000091',
        _version: '1', _source: 'baseline', stat_date: '2026-07-19', staff_code: 'S-1',
        sales_name_raw: '内部销售原值', channel_key: 'online', source_code: 'wechat',
        channel_name_raw: '内部渠道原值', version_key: 'v1', version_name_raw: '内部版本原值',
        order_no: 'ORDER-91', customer_name: '客户', wechat_group_name: '内部企微群',
        system_owner_name: '内部负责人', sales_amount_yuan: '10.00', price_amount_yuan: '10.00',
        refund_amount_yuan: '0.00', order_type: 'new', remark: '可见备注', other_note: '内部说明',
        source_workbook: 'secret.xlsx', source_sheet: 'internal', source_row_no: 9,
        import_batch_id: '88', source_row_hash: 'a'.repeat(64),
        }]];
      }
      if (/FROM v_revenue_gross_canonical/.test(sql)) return [[]];
      if (/FROM business_daily_dataset_state/.test(sql)) return [[{ generation: '1' }]];
      throw new Error(`unexpected query: ${sql}`);
    },
    async end() {},
  };
  const listed = await listDailyDataRows({
    dataset: 'revenue_order', from: '2026-07-19', to: '2026-07-19', now: NOW,
    connectionFactory: async () => listConnection,
  });
  assert.equal(listed.rows[0].values.order_no, 'ORDER-91');
  assert.equal(listed.rows[0].values.remark, '可见备注');
  for (const hidden of ['sales_name_raw', 'channel_name_raw', 'version_name_raw', 'wechat_group_name',
    'system_owner_name', 'other_note', 'source_workbook', 'source_sheet', 'source_row_no',
    'import_batch_id', 'source_row_hash']) {
    assert.equal(Object.hasOwn(listed.rows[0].values, hidden), false, hidden);
  }

  const previewConnection = {
    async execute(sql) {
      if (/FROM dim_user u/.test(sql)) return [[{
        user_id: '7', display_name: 'Operator', password_hash: 'hash', is_enabled: 1,
        role_key: 'super_admin', can_access_maintenance: 1, can_write_business_data: 1,
      }]];
      if (/FROM business_daily_change_request/.test(sql)) return [[]];
      if (/FROM fact_revenue_order t/.test(sql)) return [[]];
      throw new Error(`unexpected query: ${sql}`);
    },
    async end() {},
  };
  await assert.rejects(previewDailyDataCorrection({
    actorUserId: '7', requestKey: 'hidden-field-0001', date: '2026-07-19', reason: '验证隐藏字段不可写',
    changes: [{
      dataset: 'revenue_order', operation: 'insert', values: {
        stat_date: '2026-07-19', order_no: 'ORDER-HIDDEN', sales_amount_yuan: '1.00',
        price_amount_yuan: '1.00', refund_amount_yuan: '0.00', order_type: 'new',
        wechat_group_name: '不得写入',
      },
    }],
    now: NOW, connectionFactory: async () => previewConnection,
  }), (error) => error.code === 'DAILY_DATA_FIELD_NOT_ALLOWED');
});

test('revenue daily list marks organization monthly overrides read-only before preview', async () => {
  const connection = {
    async execute(sql) {
      if (/FROM fact_revenue_daily t/.test(sql)) return [[{
        _primary_key: '1', _record_uid: '00000000-0000-4000-8000-000000000092', _version: '1',
        stat_date: '2026-07-19', channel_key: 'online', staff_code: 'S-1',
        department_code: 'D-1', version_key: 'v1', order_type: 'new',
        recovered_amount_yuan: '10.00', actual_opening_count: 1, order_count: 1,
      }]];
      if (/FROM v_revenue_gross_canonical/.test(sql)) return [[]];
      if (/FROM v_revenue_monthly_effective_override/.test(sql)) return [[{ present: 1 }]];
      if (/FROM business_daily_dataset_state/.test(sql)) return [[{ generation: '1' }]];
      throw new Error(`unexpected query: ${sql}`);
    },
    async end() {},
  };
  const result = await listDailyDataRows({
    dataset: 'revenue_daily', from: '2026-07-19', to: '2026-07-19', now: NOW,
    connectionFactory: async () => connection,
  });
  assert.equal(result.rows[0].editable, false);
  assert.equal(result.rows[0].authority, 'monthly_override');
  assert.match(result.rows[0].readOnlyReason, /公司月度口径/);
});

test('decimal normalization keeps amounts above 2^53 exact and rejects lossy or out-of-range input', () => {
  const normalized = normalizeDailyDataValues('revenue_daily', {
    stat_date: '2026-07-20',
    channel_key: null,
    staff_code: null,
    department_code: null,
    version_key: null,
    order_type: 'new',
    recovered_amount_yuan: '9007199254740993.25',
    actual_opening_count: 0,
    order_count: 1,
  }, { now: NOW });
  assert.equal(normalized.recovered_amount_yuan, '9007199254740993.25');
  assert.throws(() => normalizeDailyDataValues('revenue_daily', {
    ...normalized,
    recovered_amount_yuan: '9007199254740993.251',
  }, { now: NOW }), (error) => error.code === 'DAILY_DATA_FIELD_INVALID');
  assert.throws(() => normalizeDailyDataValues('revenue_daily', {
    ...normalized,
    recovered_amount_yuan: '10000000000000000.00',
  }, { now: NOW }), (error) => error.code === 'DAILY_DATA_FIELD_INVALID');
});

test('canonical hashes keep decimal strings exact and ignore object insertion order', () => {
  const left = canonicalDailyDataHash('revenue_daily', {
    stat_date: '2026-07-20',
    recovered_amount_yuan: '9007199254740993.25',
    order_count: 1,
  });
  const right = canonicalDailyDataHash('revenue_daily', {
    order_count: 1,
    recovered_amount_yuan: '9007199254740993.25',
    stat_date: '2026-07-20',
  });
  assert.equal(left, right);
  assert.equal(left.length, 64);
});

test('preview amount impact uses exact decimal arithmetic and dataset business amounts', () => {
  assert.deepEqual(summarizeDailyDataAmountImpact([
    {
      dataset: 'revenue_daily', before: null,
      after: { recovered_amount_yuan: '9007199254740993.25' },
    },
    {
      dataset: 'revenue_order',
      before: { sales_amount_yuan: '100.10', refund_amount_yuan: '0.10', price_amount_yuan: '1.00' },
      after: { sales_amount_yuan: '100.20', refund_amount_yuan: '0.05', price_amount_yuan: '9999999999999999.99' },
    },
    {
      dataset: 'opening_daily', before: null, after: { opening_count: 0 },
    },
    {
      dataset: 'version_sales_daily', before: { recovered_amount_yuan: '0.20' }, after: null,
    },
    {
      dataset: 'renewal_daily', before: null, after: { renewal_amount_yuan: '0.30' },
    },
    {
      dataset: 'delivery_order',
      before: { order_price_yuan: '1.10' }, after: { order_price_yuan: '0.90' },
    },
  ]), {
    amountImpactYuan: '9007199254740993.30',
    amountImpactByDatasetYuan: {
      delivery_order: '-0.20',
      opening_daily: '0.00',
      renewal_daily: '0.30',
      revenue_daily: '9007199254740993.25',
      revenue_order: '0.15',
      version_sales_daily: '-0.20',
    },
  });
});

test('calendar distinguishes explicit zero rows from nulls and preserves total count', async () => {
  const sqlByTable = new Map();
  const connection = {
    async execute(sql) {
      if (/FROM fact_opening_account_daily/.test(sql)) {
        sqlByTable.set('opening_daily', sql);
        return [[
          { record_date: '2026-07-19', row_count: '1', explicit_zero_count: '1' },
          { record_date: '2026-07-20', row_count: '2', explicit_zero_count: '0' },
        ]];
      }
      if (/FROM fact_revenue_daily/.test(sql)) {
        sqlByTable.set('revenue_daily', sql);
        return [[{ record_date: '2026-07-20', row_count: '3', explicit_zero_count: '1' }]];
      }
      if (/FROM business_daily_change_item item/.test(sql)) return [[]];
      throw new Error(`unexpected query: ${sql}`);
    },
    async end() {},
  };
  const result = await getDailyDataCalendar({
    datasets: ['revenue_daily', 'opening_daily'],
    from: '2026-07-19',
    to: '2026-07-20',
    now: NOW,
    connectionFactory: async () => connection,
  });
  assert.deepEqual(result, {
    from: '2026-07-19',
    to: '2026-07-20',
    dates: [
      {
        date: '2026-07-19',
        byDataset: { opening_daily: { count: 1, explicitZeroCount: 1 } },
        total: 1,
        pendingCorrectionCount: 0,
        hasPendingCorrection: false,
      },
      {
        date: '2026-07-20',
        byDataset: {
          opening_daily: { count: 2, explicitZeroCount: 0 },
          revenue_daily: { count: 3, explicitZeroCount: 1 },
        },
        total: 5,
        pendingCorrectionCount: 0,
        hasPendingCorrection: false,
      },
    ],
  });
  assert.match(sqlByTable.get('opening_daily'), /t\.opening_count IS NOT NULL AND t\.opening_count = 0/);
  assert.match(sqlByTable.get('revenue_daily'), /t\.recovered_amount_yuan IS NOT NULL/);
  assert.match(sqlByTable.get('revenue_daily'), /t\.actual_opening_count IS NOT NULL/);
  assert.match(sqlByTable.get('revenue_daily'), /t\.order_count IS NOT NULL/);
});

test('If-Match parser requires one positive exact integer version', () => {
  assert.equal(parseIfMatchVersion('"12"'), '12');
  assert.equal(parseIfMatchVersion('W/"9007199254740993"'), '9007199254740993');
  assert.throws(() => parseIfMatchVersion(''), (error) => error.statusCode === 428);
  assert.throws(() => parseIfMatchVersion('"0"'), (error) => error.code === 'DAILY_DATA_VERSION_INVALID');
});

test('pending impact reports only unsuperseded, unreverted manual correction batches', async () => {
  const connection = {
    async execute(sql, params) {
      if (/FROM business_daily_dataset_state/.test(sql)) {
        return [[{ generation: params[0] === 'opening_daily' ? '5' : '8' }]];
      }
      assert.match(sql, /FROM business_daily_change_set/);
      assert.match(sql, /manual_batch/);
      assert.match(sql, /item\.superseded_at IS NULL/);
      assert.deepEqual(params, ['opening_daily', 'revenue_daily']);
      return [[
        { change_set_id: '11', dataset_key: 'opening_daily', record_date: '2026-07-19', change_count: 2 },
        { change_set_id: '12', dataset_key: 'revenue_daily', record_date: '2026-07-20', change_count: 1 },
      ]];
    },
  };
  const impact = await getPendingCorrectionImpact(connection, {
    datasets: ['revenue_daily', 'opening_daily', 'revenue_daily'],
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
    datasets: ['opening_daily', 'revenue_daily'],
    generations: { opening_daily: '5', revenue_daily: '8' },
  });
  assert.match(impact.confirmationToken, /^[0-9a-f]{64}$/);
});

test('history rejects non-super actors and grants cross-user undo to super_admin', async () => {
  const historyForRole = async (roleKey) => {
    const connection = {
      async execute(sql) {
        if (/FROM dim_user u/.test(sql)) return [[{
          user_id: '2', display_name: 'Reviewer', password_hash: 'hash', is_enabled: 1,
          role_key: roleKey, can_access_maintenance: 1, can_write_business_data: 1,
          can_bulk_import: 1,
        }]];
        if (/FROM business_daily_change_set cs/.test(sql)) return [[{
          change_set_id: '7', kind: 'manual_update', reason: '跨账号撤销权限测试',
          actor_user_id: '1', actor_name: 'Original', row_count: 1,
          created_at: '2026-07-19T00:00:00.000Z', undo_expires_at: '2026-08-01T00:00:00.000Z',
          reverted_by_change_set_id: null, reverted_at: null, superseded_at: null,
          superseded_source: null, payload_purged_at: null,
        }]];
        if (/FROM business_daily_change_item/.test(sql)) return [[]];
        throw new Error(`unexpected query: ${sql}`);
      },
      async end() {},
    };
    return listDailyDataHistory({
      actorUserId: '2', now: NOW, connectionFactory: async () => connection,
    });
  };
  await assert.rejects(
    historyForRole('admin'),
    (error) => error.code === 'DAILY_DATA_FORBIDDEN' && error.statusCode === 403,
  );
  assert.equal((await historyForRole('super_admin')).items[0].undoable, true);
});

test('history keeps a partially superseded batch pending only for its uncovered rows', async () => {
  const connection = {
    async execute(sql) {
      if (/FROM dim_user u/.test(sql)) return [[{
        user_id: '3', display_name: 'Operator', password_hash: 'hash', is_enabled: 1,
        role_key: 'super_admin', can_access_maintenance: 1, can_write_business_data: 1,
      }]];
      if (/FROM business_daily_change_set cs/.test(sql)) return [[{
        change_set_id: '81', kind: 'manual_batch', reason: '跨类型精确修正',
        actor_user_id: '3', actor_name: 'Operator', row_count: 2,
        created_at: '2026-07-19T00:00:00.000Z', undo_expires_at: '2026-08-18T00:00:00.000Z',
        reverted_by_change_set_id: null, reverted_at: null, superseded_at: null,
        superseded_source: null, payload_purged_at: null,
      }]];
      if (/FROM business_daily_change_item/.test(sql)) return [[
        {
          change_set_id: '81', dataset_key: 'opening_daily', record_uid: '00000000-0000-4000-8000-000000000081',
          action: 'insert', record_date: '2026-07-19', before_json: null,
          after_json: JSON.stringify({ stat_date: '2026-07-19', opening_count: 1, opening_metric_type: 'business' }),
          superseded_at: '2026-07-20T00:00:00.000Z', superseded_source: 'full_excel_import',
        },
        {
          change_set_id: '81', dataset_key: 'delivery_order', record_uid: '00000000-0000-4000-8000-000000000082',
          action: 'insert', record_date: '2026-07-19', before_json: null,
          after_json: JSON.stringify({
            delivery_order_code: 'IT-81', delivery_date: '2026-07-19', engineer_staff_code: 'DEL-2101',
            customer_name: '测试客户', order_price_yuan: '10.00', knowledge_base_configured: true,
          }),
          superseded_at: null, superseded_source: null,
        },
      ]];
      throw new Error(`unexpected query: ${sql}`);
    },
    async end() {},
  };
  const result = await listDailyDataHistory({
    actorUserId: '3', now: NOW, connectionFactory: async () => connection,
  });
  assert.equal(result.items[0].status, 'partially_superseded');
  assert.equal(result.items[0].undoable, false);
  assert.equal(result.items[0].pendingExcelSync, true);
  assert.deepEqual(result.items[0].diffs.map((item) => [item.dataset, item.superseded]), [
    ['opening_daily', true],
    ['delivery_order', false],
  ]);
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
    datasets: ['opening_daily', 'revenue_daily'],
    source: 'full_excel_import',
    actorUserId: '7',
    auditId: '88',
  });
  assert.deepEqual(result, {
    supersededBatchCount: 2,
    supersededItemCount: 3,
    datasets: ['opening_daily', 'revenue_daily'],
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
        assert.match(normalized, /item\.before_json ->> 'stat_date'/);
        assert.deepEqual(params, [
          'opening_daily',
          '2026-07-01', '2026-07-16',
          '2026-07-01', '2026-07-16',
        ]);
        return [[{
          item_id: '502', change_set_id: '52', dataset_key: 'opening_daily', record_uid: recordUid,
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
    datasets: ['opening_daily'], source: 'admin_range_clear', actorUserId: '9',
    coverageByDataset: {
      opening_daily: {
        dateRanges: [{ startDate: '2026-07-01', endExclusive: '2026-07-16' }],
      },
    },
  });
  assert.equal(result.supersededItemCount, 1);
  const headUpdate = calls.find((call) => /UPDATE business_daily_record_head h/.test(call.sql));
  assert.deepEqual(headUpdate.params, ['opening_daily', 'business', recordUid]);
});
