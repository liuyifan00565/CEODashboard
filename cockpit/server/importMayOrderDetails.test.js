import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { persistMayOrderDetails } from './importMayOrderDetails.js';

const EXISTING_UID = '00000000-0000-4000-8000-000000005001';
const DELETED_UID = '00000000-0000-4000-8000-000000005002';

function mayRow(overrides = {}) {
  return {
    stat_date: '2026-05-12',
    sales_name_raw: '黄李莉',
    channel_key: 'online',
    channel_name_raw: '线上自营',
    version_name_raw: '启航版',
    order_no: 'MAY-ORDER-1',
    customer_name: '安全测试客户',
    wechat_group_name: '安全测试群',
    system_owner_name: '黄李莉',
    sales_amount_yuan: 16800,
    price_amount_yuan: 16800,
    refund_amount_yuan: 0,
    order_type: 'new',
    remark: null,
    other_note: null,
    source_workbook: 'Book2.xlsx',
    source_sheet: '黄李莉',
    source_row_no: 2,
    source_row_hash: 'a'.repeat(64),
    ...overrides,
  };
}

function mockConnection({
  existingOrder = null,
  duplicateOrder = null,
  correctionRecordUids = [],
  failInsert = false,
  failDatasetState = false,
} = {}) {
  const calls = [];
  const events = [];
  const connection = {
    calls,
    events,
    async beginTransaction() { events.push('begin'); },
    async commit() { events.push('commit'); },
    async rollback() { events.push('rollback'); },
    async execute(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      calls.push({ sql: normalized, params });
      if (normalized.includes('GET_LOCK')) {
        events.push('get-lock');
        return [[{ acquired: 1 }]];
      }
      if (normalized.includes('RELEASE_LOCK')) {
        events.push('release-lock');
        return [[{ released: 1 }]];
      }
      if (normalized.includes('information_schema.columns')) {
        return [[
          { column_name: 'record_uid' },
          { column_name: 'order_no', is_nullable: 'NO' },
          { column_name: 'source_row_hash' },
          { column_name: 'source_workbook' },
          { column_name: 'source_sheet' },
          { column_name: 'import_batch_id' },
        ]];
      }
      if (normalized.includes('FROM pg_indexes')) {
        return [[{ indexname: 'uq_fact_revenue_order_order_no', indexdef: 'CREATE UNIQUE INDEX uq_fact_revenue_order_order_no ON public.fact_revenue_order USING btree (order_no)' }]];
      }
      if (normalized.includes('jsonb_array_elements_text') && normalized.includes('HAVING COUNT(*) > 1')) {
        return [duplicateOrder ? [{ order_no: duplicateOrder }] : []];
      }
      if (normalized.startsWith('SELECT CAST(existing.order_id AS TEXT)')) {
        return [existingOrder ? [{ order_no_matches: 1, ...existingOrder }] : []];
      }
      if (normalized.startsWith('SELECT item.record_uid')) {
        return [correctionRecordUids.map((record_uid) => ({ record_uid }))];
      }
      if (normalized.startsWith('SELECT CAST(channel_id AS TEXT)')) return [[{ channel_id: '9007199254740901' }]];
      if (normalized.startsWith('SELECT CAST(department_id AS TEXT)')) return [[{ department_id: '9007199254740902' }]];
      if (normalized.startsWith('SELECT CAST(staff_id AS TEXT)')) return [[{ staff_id: '9007199254740903' }]];
      if (normalized.startsWith('SELECT CAST(version_id AS TEXT)')) return [[{ version_id: '9007199254740904' }]];
      if (normalized.startsWith('INSERT INTO import_batch')) return [{ insertId: '9007199254740995' }];
      if (normalized.startsWith('INSERT INTO fact_revenue_order') && failInsert) {
        const error = new Error('duplicate');
        error.code = 'ER_DUP_ENTRY';
        throw error;
      }
      if (normalized.startsWith('SELECT record_uid FROM fact_revenue_order')) {
        return [[{ record_uid: existingOrder?.record_uid || EXISTING_UID }]];
      }
      if (normalized.startsWith('SELECT CAST(item.item_id AS TEXT)')) {
        return [[{
          item_id: '9007199254741001',
          change_set_id: '9007199254741002',
          dataset_key: 'revenue_order',
          record_uid: DELETED_UID,
        }]];
      }
      if (normalized.startsWith('INSERT INTO business_daily_dataset_state') && failDatasetState) {
        throw new Error('dataset state unavailable');
      }
      return [{ affectedRows: 1 }];
    },
  };
  return connection;
}

test('empty or replacement-mode May imports stop before lock, transaction, or database reads', async () => {
  let touched = false;
  const connection = {
    async execute() { touched = true; throw new Error('database must not be touched'); },
    async beginTransaction() { touched = true; },
  };
  await assert.rejects(
    persistMayOrderDetails(connection, []),
    (error) => error.code === 'EMPTY_MAY_ORDER_IMPORT',
  );
  await assert.rejects(
    persistMayOrderDetails(connection, [mayRow()], { mode: 'replace' }),
    (error) => error.code === 'MAY_ORDER_IMPORT_MODE_UNSUPPORTED',
  );
  assert.equal(touched, false);
});

test('incremental May import rejects protected customer-workbook and non-May sources before writes', async () => {
  const cases = [
    {
      source_workbook: 'customers.xlsx',
      source_sheet: '　销售回款表明细　',
      import_module: 'customer-workbook',
      message: /受保护的客户工作簿/,
    },
    {
      source_workbook: 'self-operated.xlsx',
      source_sheet: '4月',
      import_module: 'self-operated-revenue',
      message: /非 5 月明细导入来源/,
    },
  ];
  for (const source of cases) {
    const connection = mockConnection({
      existingOrder: {
        order_id: '9007199254740993',
        record_uid: EXISTING_UID,
        order_no: 'MAY-ORDER-1',
        revenue_year: '2026',
        source_row_hash: 'b'.repeat(64),
        ...source,
      },
    });
    await assert.rejects(
      persistMayOrderDetails(connection, [mayRow()]),
      (error) => {
        assert.equal(error.code, 'MAY_ORDER_NO_CONFLICT');
        assert.equal(error.statusCode, 409);
        assert.match(error.message, source.message);
        return true;
      },
    );
    assert.equal(connection.calls.some((call) => call.sql.startsWith('INSERT INTO import_batch')), false);
    assert.equal(connection.calls.some((call) => call.sql.startsWith('INSERT INTO fact_revenue_order')), false);
    assert.equal(connection.calls.some((call) => call.sql.startsWith('UPDATE fact_revenue_order')), false);
    assert.deepEqual(connection.events, ['get-lock', 'begin', 'rollback', 'release-lock']);
  }
});

test('incremental May import updates only its own locked row and supersedes exact order plus affected years atomically', async () => {
  const connection = mockConnection({
    existingOrder: {
      order_id: '9007199254740993',
      record_uid: EXISTING_UID,
      order_no: 'MAY-ORDER-1',
      revenue_year: '2025',
      source_workbook: 'Book1.xlsx',
      source_sheet: '历史人员',
      source_row_hash: 'b'.repeat(64),
      import_module: 'may-order-details',
    },
    correctionRecordUids: [DELETED_UID],
  });

  const result = await persistMayOrderDetails(connection, [mayRow()]);

  assert.deepEqual(result, {
    batchId: '9007199254740995',
    importedRows: 1,
    insertedRows: 0,
    updatedRows: 1,
    mode: 'incremental',
  });
  const update = connection.calls.find((call) => call.sql.startsWith('UPDATE fact_revenue_order'));
  assert.ok(update);
  assert.equal(update.params.at(-1), '9007199254740993');
  assert.equal(connection.calls.some((call) => (
    call.sql.startsWith('INSERT INTO fact_revenue_order') && call.sql.includes('ON CONFLICT')
  )), false);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM fact_revenue_order')), false);
  const supersedeRead = connection.calls.find((call) => call.sql.startsWith('SELECT CAST(item.item_id AS TEXT)'));
  assert.ok(supersedeRead.params.includes(EXISTING_UID));
  assert.ok(supersedeRead.params.includes(DELETED_UID));
  assert.ok(supersedeRead.params.includes('2025-01-01'));
  assert.ok(supersedeRead.params.includes('2026-01-01'));
  assert.ok(supersedeRead.params.includes('2027-01-01'));
  const stateWrites = connection.calls.filter((call) => call.sql.startsWith('INSERT INTO business_daily_dataset_state'));
  assert.deepEqual(stateWrites.map((call) => call.params), [
    ['revenue_daily', 'business'],
    ['revenue_order', 'business'],
  ]);
  const supersedeWrite = connection.calls.find((call) => call.sql.startsWith('UPDATE business_daily_change_item'));
  assert.equal(supersedeWrite.params[0], 'may-order-details:9007199254740995');
  assert.deepEqual(connection.events, ['get-lock', 'begin', 'commit', 'release-lock']);
});

test('duplicate workbook order numbers and final unique-key races rollback without partial import', async () => {
  const duplicateConnection = mockConnection({ duplicateOrder: 'MAY-ORDER-1' });
  await assert.rejects(
    persistMayOrderDetails(duplicateConnection, [
      mayRow(),
      mayRow({ order_no: 'may-order-1', source_row_no: 3, source_row_hash: 'b'.repeat(64) }),
    ]),
    (error) => error.code === 'MAY_ORDER_NO_CONFLICT' && /重复订单号/.test(error.message),
  );
  assert.equal(duplicateConnection.calls.some((call) => call.sql.startsWith('SELECT CAST(existing.order_id AS TEXT)')), false);
  assert.deepEqual(duplicateConnection.events, ['get-lock', 'begin', 'rollback', 'release-lock']);

  const raceConnection = mockConnection({ failInsert: true });
  await assert.rejects(
    persistMayOrderDetails(raceConnection, [mayRow()]),
    (error) => error.code === 'MAY_ORDER_NO_CONFLICT' && /并发冲突/.test(error.message),
  );
  assert.deepEqual(raceConnection.events, ['get-lock', 'begin', 'rollback', 'release-lock']);
});

test('daily-correction invalidation failure rolls back the May order write and batch together', async () => {
  const connection = mockConnection({ failDatasetState: true });
  await assert.rejects(
    persistMayOrderDetails(connection, [mayRow()]),
    /dataset state unavailable/,
  );
  assert.equal(connection.calls.some((call) => call.sql.startsWith('INSERT INTO fact_revenue_order')), true);
  assert.deepEqual(connection.events, ['get-lock', 'begin', 'rollback', 'release-lock']);
});

test('May import source remains explicitly incremental and contains no replacement delete', () => {
  const source = fs.readFileSync(new URL('./importMayOrderDetails.js', import.meta.url), 'utf8');
  assert.match(source, /const IMPORT_MODE = 'incremental'/);
  assert.doesNotMatch(source, /DELETE FROM fact_revenue_order/);
  assert.doesNotMatch(source, /ON CONFLICT/);
  assert.match(source, /CAST\(existing\.order_id AS TEXT\) AS order_id/);
});
