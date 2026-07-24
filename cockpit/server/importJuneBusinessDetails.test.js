import assert from 'node:assert/strict';
import test from 'node:test';

import mysql from 'mysql2/promise';
import * as XLSX from 'xlsx';

import {
  parseJuneBusinessWorkbooks,
  persistJuneBusinessDetails,
} from './importJuneBusinessDetails.js';

function workbookBuffer(sheets) {
  const workbook = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), name);
  }
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

function order(overrides = {}) {
  return {
    stat_date: '2026-06-18',
    sales_name_raw: null,
    channel_key: 'online',
    channel_name_raw: '线上',
    version_name_raw: null,
    order_no: 'JUNE-001',
    customer_name: '安全测试客户',
    wechat_group_name: null,
    system_owner_name: null,
    sales_amount_yuan: 100,
    price_amount_yuan: 100,
    refund_amount_yuan: 0,
    order_type: 'new',
    remark: null,
    other_note: null,
    source_workbook: 'Book3.xlsx',
    source_sheet: '代理明细',
    source_row_no: 3,
    source_row_hash: 'a'.repeat(64),
    ...overrides,
  };
}

function payload(orders) {
  const completeOrders = [...orders];
  if (completeOrders.length) {
    if (!completeOrders.some((row) => row.source_workbook === 'Book3.xlsx')) {
      completeOrders.push(order({ order_no: 'JUNE-AGENT-COMPANION', source_row_hash: 'e'.repeat(64) }));
    }
    if (!completeOrders.some((row) => row.source_workbook === '6月提成核算-回款明细（最终定版）.xlsx')) {
      completeOrders.push(order({
        order_no: 'JUNE-PAYMENT-COMPANION',
        source_workbook: '6月提成核算-回款明细（最终定版）.xlsx',
        source_sheet: '销售回款表明细',
        source_row_no: 2,
        source_row_hash: 'f'.repeat(64),
      }));
    }
  }
  return {
    orders: completeOrders,
    trials: [],
    trialBehaviors: [],
    refunds: [],
    sourceIntegrity: {
      agentOrderStructureValid: true,
      paymentOrderStructureValid: true,
      trialStructureValid: true,
      refundStructureValid: true,
      agentFormalOrderCount: completeOrders.filter((row) => row.source_workbook === 'Book3.xlsx').length,
      paymentFormalOrderCount: completeOrders.filter((row) => (
        row.source_workbook === '6月提成核算-回款明细（最终定版）.xlsx'
        && row.source_sheet === '销售回款表明细'
      )).length,
    },
  };
}

const OLD_UID = '11111111-1111-4111-8111-111111111111';
const DELETED_UID = '22222222-2222-4222-8222-222222222222';
const NEW_UID = '33333333-3333-4333-8333-333333333333';

function mockConnection({
  conflicts = [],
  databaseDuplicates = [],
  oldOrders = [],
  correctionRows = [],
  importedOrders = [],
  duplicateOnInsert = false,
  failDatasetState = false,
  channelId = '11',
  batchInsertId = '9201',
  schemaSafe = true,
} = {}) {
  const statements = [];
  const events = [];
  const connection = {
    async beginTransaction() { events.push('begin'); },
    async commit() { events.push('commit'); },
    async rollback() { events.push('rollback'); },
    async execute(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push({ sql: normalized, params });
      if (normalized.startsWith('SELECT column_name, is_nullable FROM information_schema.columns')) {
        return [schemaSafe ? [
          { column_name: 'order_no', is_nullable: 'NO' },
          { column_name: 'record_uid', is_nullable: 'NO' },
          { column_name: 'import_batch_id', is_nullable: 'YES' },
        ] : [
          { column_name: 'order_no', is_nullable: 'YES' },
          { column_name: 'import_batch_id', is_nullable: 'YES' },
        ]];
      }
      if (normalized.startsWith('SELECT idx.indisunique AS is_unique')) {
        return [schemaSafe ? [{ is_unique: true, column_names: 'order_no' }] : []];
      }
      if (normalized.includes('GET_LOCK')) return [[{ acquired: 1 }]];
      if (normalized.includes('RELEASE_LOCK')) {
        events.push('release');
        return [[{ released: 1 }]];
      }
      if (normalized.startsWith('SELECT MIN(candidate.order_no) AS order_no')) return [databaseDuplicates];
      if (normalized.startsWith('SELECT candidate.order_no AS candidate_order_no')) return [conflicts];
      if (normalized.startsWith('SELECT revenue_order.record_uid, revenue_order.stat_date')) return [oldOrders];
      if (normalized.startsWith('SELECT item.record_uid,')) return [correctionRows];
      if (normalized.startsWith('SELECT CAST(channel_id AS TEXT) AS channel_id FROM dim_channel')) {
        return [[{ channel_id: channelId }]];
      }
      if (normalized.startsWith('INSERT INTO import_batch')) return [{ insertId: batchInsertId }];
      if (normalized.startsWith('INSERT INTO fact_revenue_order') && duplicateOnInsert) {
        const error = new Error('duplicate');
        error.code = 'ER_DUP_ENTRY';
        throw error;
      }
      if (normalized.startsWith('SELECT record_uid, stat_date FROM fact_revenue_order')
          && normalized.includes('import_batch_id = ?')) return [importedOrders];
      if (normalized.startsWith('SELECT CAST(item.item_id AS TEXT)')) {
        return [[{
          item_id: '77',
          change_set_id: '7',
          dataset_key: 'revenue_order',
          record_uid: OLD_UID,
        }]];
      }
      if (normalized.startsWith('INSERT INTO business_daily_dataset_state')) {
        events.push(`generation:${params[0]}`);
        if (failDatasetState) throw new Error('dataset state unavailable');
      }
      return [{ affectedRows: 1 }];
    },
  };
  return { connection, statements, events };
}

test('generates a stable non-empty order number when a June source row has none', () => {
  const agent = workbookBuffer({
    代理明细: [
      ['代理明细'],
      ['日期', '客户', '版本', '订单号', '金额'],
      ['2026-06-18', '客户甲', '启航版', null, 100],
    ],
  });
  const payment = workbookBuffer({
    销售回款表明细: [[
      '发放日期', '需计算回款', '销售', '线索来源', '版本', '购买类型', '订单号',
    ]],
    试用转正式表: [[
      '客户名（与后台负责人字段一致）', '开户日期', '试用到期日期', '销售',
    ]],
    退款明细: [['客户', '退款日期', '付款日期', '退款金额']],
  });
  const first = parseJuneBusinessWorkbooks(agent, payment);
  const second = parseJuneBusinessWorkbooks(agent, payment);
  assert.equal(first.orders.length, 1);
  assert.match(first.orders[0].order_no, /^june-order-[a-f0-9]{32}$/);
  assert.equal(first.orders[0].order_no, second.orders[0].order_no);
});

test('deduplicates repeated blank-order Book3 rows before assigning synthetic keys', () => {
  const agent = workbookBuffer({
    代理明细: [
      ['代理明细'],
      ['日期', '客户', '版本', '订单号', '金额'],
      ['2026-06-18', '重复客户', '启航版', null, 100],
      ['2026-06-18', '重复客户', '启航版', null, 100],
    ],
  });
  const payment = workbookBuffer({
    销售回款表明细: [[
      '发放日期', '需计算回款', '销售', '线索来源', '版本', '购买类型', '订单号',
    ]],
    试用转正式表: [[
      '客户名（与后台负责人字段一致）', '开户日期', '试用到期日期', '销售',
    ]],
    退款明细: [['客户', '退款日期', '付款日期', '退款金额']],
  });
  const parsed = parseJuneBusinessWorkbooks(agent, payment);
  assert.equal(parsed.orders.length, 1);
  assert.equal(parsed.skipped.book3DuplicateRows, 1);
});

test('deduplicates repeated blank-order payment rows using their raw business key', () => {
  const agent = workbookBuffer({
    代理明细: [
      ['代理明细'],
      ['日期', '客户', '版本', '订单号', '金额'],
      ['2026-06-18', '代理客户', '启航版', 'AGENT-001', 100],
    ],
  });
  const paymentHeader = [
    '发放日期', '需计算回款', '销售', '上级', '线索来源', '购买类型', '版本',
    '企微客户群群名', '福客系统负责人', '订单号', '试用转正式', '备注',
  ];
  const paymentRow = [
    '2026-06-18', 200, '销售甲', '经理甲', '线上', '新签', '启航版',
    '客户群甲', '客户甲', null, null, null,
  ];
  const payment = workbookBuffer({
    销售回款表明细: [paymentHeader, paymentRow, paymentRow],
    试用转正式表: [[
      '客户名（与后台负责人字段一致）', '开户日期', '试用到期日期', '销售',
    ]],
    退款明细: [['客户', '退款日期', '付款日期', '退款金额']],
  });
  const parsed = parseJuneBusinessWorkbooks(agent, payment);
  assert.equal(parsed.orders.length, 2);
  assert.equal(parsed.skipped.paymentDuplicateRows, 1);
});

test('rejects a valid Book3 paired with blank payment sheets before replacement', () => {
  const agent = workbookBuffer({
    代理明细: [
      ['代理明细'],
      ['日期', '客户', '版本', '订单号', '金额'],
      ['2026-06-18', '客户甲', '启航版', 'AGENT-001', 100],
    ],
  });
  const blankPayment = workbookBuffer({
    销售回款表明细: [[]],
    试用转正式表: [[]],
    退款明细: [[]],
  });
  assert.throws(
    () => parseJuneBusinessWorkbooks(agent, blankPayment),
    (error) => error.code === 'JUNE_WORKBOOK_STRUCTURE_INVALID',
  );
});

test('rejects an empty June order payload before acquiring a lock or deleting old rows', async () => {
  let touched = false;
  const connection = {
    async execute() { touched = true; throw new Error('database must not be touched'); },
    async beginTransaction() { touched = true; },
  };
  await assert.rejects(
    persistJuneBusinessDetails(connection, payload([])),
    (error) => error.code === 'EMPTY_JUNE_BUSINESS_IMPORT',
  );
  assert.equal(touched, false);
});

test('rejects a partial source when Book3 has orders but payment has no formal order', async () => {
  let touched = false;
  const connection = { async execute() { touched = true; } };
  const parsed = payload([order()]);
  parsed.orders = parsed.orders.filter((row) => row.source_workbook === 'Book3.xlsx');
  parsed.sourceIntegrity.paymentFormalOrderCount = 0;
  await assert.rejects(
    persistJuneBusinessDetails(connection, parsed),
    (error) => error.code === 'EMPTY_JUNE_ORDER_SOURCE',
  );
  assert.equal(touched, false);
});

test('rejects an unmigrated order schema before lock, transaction, or delete', async () => {
  const { connection, statements, events } = mockConnection({ schemaSafe: false });
  await assert.rejects(
    persistJuneBusinessDetails(connection, payload([order()])),
    (error) => error.code === 'JUNE_SCHEMA_UNSAFE' && error.statusCode === 503,
  );
  assert.deepEqual(events, []);
  assert.equal(statements.some((entry) => entry.sql.includes('GET_LOCK')), false);
  assert.equal(statements.some((entry) => entry.sql.startsWith('DELETE FROM fact_revenue_order revenue_order')), false);
});

test('rejects NFKC/case-equivalent order numbers in one batch before database access', async () => {
  let touched = false;
  const connection = { async execute() { touched = true; } };
  await assert.rejects(
    persistJuneBusinessDetails(connection, payload([
      order({ order_no: 'ＡＢＣ-1' }),
      order({ order_no: 'abc-1', source_row_no: 4, source_row_hash: 'b'.repeat(64) }),
    ])),
    (error) => error.code === 'JUNE_ORDER_NO_CONFLICT',
  );
  assert.equal(touched, false);
});

test('rejects order rows outside the fixed June workbook and sheet allowlist', async () => {
  let touched = false;
  const connection = { async execute() { touched = true; } };
  await assert.rejects(
    persistJuneBusinessDetails(connection, payload([order({
      source_workbook: 'untrusted.xlsx',
      source_sheet: '销售回款表明细',
    })])),
    (error) => error.code === 'JUNE_ORDER_SOURCE_INVALID',
  );
  assert.equal(touched, false);
});

test('rejects batch duplicates detected by the database collation before any delete', async () => {
  const { connection, statements, events } = mockConnection({
    databaseDuplicates: [{ order_no: 'résumé-1' }],
  });
  await assert.rejects(
    persistJuneBusinessDetails(connection, payload([
      order({ order_no: 'resume-1' }),
      order({ order_no: 'résumé-1', source_row_no: 4, source_row_hash: 'b'.repeat(64) }),
    ])),
    (error) => error.code === 'JUNE_ORDER_NO_CONFLICT',
  );
  assert.deepEqual(events, ['begin', 'rollback', 'release']);
  assert.equal(statements.some((entry) => entry.sql.startsWith('DELETE FROM fact_revenue_order revenue_order')), false);
});

test('locks and rejects an order number owned by another source without deleting anything', async () => {
  const { connection, statements, events } = mockConnection({
    conflicts: [{
      order_no: 'JUNE-001',
      source_workbook: 'customer-authority.xlsx',
      source_sheet: '销售回款表明细',
    }],
  });
  await assert.rejects(
    persistJuneBusinessDetails(connection, payload([order()])),
    (error) => error.code === 'JUNE_ORDER_NO_CONFLICT' && /禁止覆盖/.test(error.message),
  );
  assert.deepEqual(events, ['begin', 'rollback', 'release']);
  assert.equal(statements.some((entry) => entry.sql.startsWith('DELETE FROM fact_revenue_order revenue_order')), false);
  assert.ok(statements.some((entry) => entry.sql.startsWith('SELECT candidate.order_no AS candidate_order_no') && entry.sql.endsWith('FOR UPDATE OF existing')));
});

test('a customer upload named Book3.xlsx is not mistaken for a June-owned order', async () => {
  const { connection, statements } = mockConnection({
    conflicts: [{
      candidate_order_no: 'JUNE-001',
      order_id: '91',
      order_no: 'JUNE-001',
      source_workbook: 'Book3.xlsx',
      source_sheet: '代理明细',
      import_module: null,
    }],
  });
  await assert.rejects(
    persistJuneBusinessDetails(connection, payload([order()])),
    (error) => error.code === 'JUNE_ORDER_NO_CONFLICT',
  );
  assert.equal(statements.some((entry) => entry.sql.startsWith('DELETE FROM fact_revenue_order revenue_order')), false);
});

test('explicitly replaces a matching web correction while preserving its stable record uid', async () => {
  const { connection, statements } = mockConnection({
    conflicts: [{
      candidate_order_no: 'JUNE-001',
      order_id: '81',
      record_uid: OLD_UID,
      stat_date: '2025-12-31',
      order_no: 'JUNE-001',
      source_workbook: 'web-correction',
      source_sheet: '网页修正',
    }],
    importedOrders: [{ record_uid: OLD_UID, stat_date: '2026-06-18' }],
  });
  await persistJuneBusinessDetails(connection, payload([order()]));
  const update = statements.find((entry) => entry.sql.startsWith('UPDATE fact_revenue_order'));
  assert.ok(update);
  assert.equal(update.params.at(-1), '81');
  assert.equal(statements.filter((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_order')).length, 1);
  const supersedeSelect = statements.find((entry) => entry.sql.startsWith('SELECT CAST(item.item_id AS TEXT)'));
  assert.ok(supersedeSelect.params.includes(OLD_UID));
  assert.ok(supersedeSelect.params.includes('2025-01-01'));
});

test('supersedes exact order corrections and all affected revenue years in the import transaction', async () => {
  const { connection, statements, events } = mockConnection({
    oldOrders: [{ record_uid: OLD_UID, stat_date: '2025-12-31' }],
    correctionRows: [{ record_uid: DELETED_UID, before_date: '2024-12-31', after_date: null }],
    importedOrders: [{ record_uid: NEW_UID, stat_date: '2026-06-18' }],
  });
  const result = await persistJuneBusinessDetails(connection, payload([order()]));
  assert.deepEqual(result, { batchId: '9201', importedOrders: 2, importedTrials: 0, importedRefunds: 0 });
  assert.deepEqual(events, [
    'begin',
    'generation:revenue_daily',
    'generation:revenue_order',
    'commit',
    'release',
  ]);

  const supersedeSelect = statements.find((entry) => entry.sql.startsWith('SELECT CAST(item.item_id AS TEXT)'));
  assert.ok(supersedeSelect);
  for (const expected of [
    '2024-01-01', '2025-01-01', '2026-01-01', '2027-01-01',
    OLD_UID, DELETED_UID, NEW_UID,
  ]) {
    assert.ok(supersedeSelect.params.includes(expected), `missing supersede coverage ${expected}`);
  }
  const supersedeUpdate = statements.find((entry) => entry.sql.startsWith('UPDATE business_daily_change_item'));
  assert.equal(supersedeUpdate.params[0], 'june-business-details:9201');

  const orderInsert = statements.find((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_order'));
  assert.doesNotMatch(orderInsert.sql, /ON CONFLICT/);
  const orderDelete = statements.find((entry) => entry.sql.startsWith('DELETE FROM fact_revenue_order revenue_order'));
  assert.match(orderDelete.sql, /USING import_batch batch/);
  assert.match(orderDelete.sql, /batch\.module = \?/);
  assert.match(orderDelete.sql, /revenue_order\.source_workbook = \?/);
  assert.equal(statements.some((entry) => /fact_compute|external_compute/i.test(entry.sql)), false);
});

test('a post-preflight unique-key race rolls back old deletes and never advances generations', async () => {
  const { connection, events } = mockConnection({ duplicateOnInsert: true });
  await assert.rejects(
    persistJuneBusinessDetails(connection, payload([order()])),
    (error) => error.code === 'JUNE_ORDER_NO_CONFLICT' && /并发冲突/.test(error.message),
  );
  assert.deepEqual(events, ['begin', 'rollback', 'release']);
});

test('daily correction generation failure rolls back the entire June replacement', async () => {
  const { connection, events } = mockConnection({
    importedOrders: [{ record_uid: NEW_UID, stat_date: '2026-06-18' }],
    failDatasetState: true,
  });
  await assert.rejects(
    persistJuneBusinessDetails(connection, payload([order()])),
    /dataset state unavailable/,
  );
  assert.deepEqual(events, ['begin', 'generation:revenue_daily', 'rollback', 'release']);
});

test('preserves BIGINT identifiers as decimal strings and rejects an unsafe numeric insert id', async () => {
  const largeId = '900719925474099312345';
  const successful = mockConnection({
    channelId: largeId,
    batchInsertId: largeId,
    importedOrders: [{ record_uid: NEW_UID, stat_date: '2026-06-18' }],
  });
  const result = await persistJuneBusinessDetails(successful.connection, payload([order()]));
  assert.equal(result.batchId, largeId);
  const orderInsert = successful.statements.find((entry) => entry.sql.startsWith('INSERT INTO fact_revenue_order'));
  assert.equal(orderInsert.params[3], largeId);
  const supersedeUpdate = successful.statements.find((entry) => entry.sql.startsWith('UPDATE business_daily_change_item'));
  assert.equal(supersedeUpdate.params[0], `june-business-details:${largeId}`);

  const unsafe = mockConnection({ batchInsertId: Number.MAX_SAFE_INTEGER + 1 });
  await assert.rejects(
    persistJuneBusinessDetails(unsafe.connection, payload([order()])),
    /超出 JavaScript 安全整数范围/,
  );
  assert.deepEqual(unsafe.events, ['begin', 'rollback', 'release']);
});

test('MySQL 8.4 atomically takes over a web correction without touching compute slices', {
  skip: process.env.JUNE_BUSINESS_INTEGRATION_TEST !== '1',
}, async () => {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'ceo_dashboard',
    charset: 'utf8mb4',
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
  });
  const orderNo = 'JUNE-INTEGRATION-WEB-001';
  const sameNameUserOrderNo = 'JUNE-INTEGRATION-USER-BOOK3-001';
  try {
    await connection.execute('DELETE FROM fact_revenue_order WHERE order_no IN (?, ?)', [orderNo, sameNameUserOrderNo]);
    await connection.execute(`
      INSERT INTO fact_revenue_order (
        stat_date, order_no, sales_amount_yuan, price_amount_yuan, refund_amount_yuan,
        order_type, source_workbook, source_sheet
      ) VALUES ('2025-12-31', ?, 1, 1, 0, 'new', 'web-correction', '网页修正')
    `, [orderNo]);
    await connection.execute(`
      INSERT INTO fact_revenue_order (
        stat_date, order_no, sales_amount_yuan, price_amount_yuan, refund_amount_yuan,
        order_type, source_workbook, source_sheet
      ) VALUES ('2026-06-18', ?, 1, 1, 0, 'new', 'Book3.xlsx', '代理明细')
    `, [sameNameUserOrderNo]);
    const [beforeOrder] = await connection.execute(
      'SELECT record_uid FROM fact_revenue_order WHERE order_no = ?',
      [orderNo],
    );
    const [computeBefore] = await connection.execute(`
      SELECT record_uid, stat_date, channel_id, staff_id, opening_count, opening_metric_type
        FROM fact_opening_account_daily
       WHERE opening_metric_type = 'external_compute_new_customer'
       ORDER BY record_uid
    `);

    await persistJuneBusinessDetails(connection, payload([order({
      order_no: orderNo,
      stat_date: '2026-06-18',
      source_row_hash: 'c'.repeat(64),
    })]));

    const [afterOrder] = await connection.execute(`
      SELECT revenue_order.record_uid, revenue_order.stat_date,
             revenue_order.source_workbook, revenue_order.source_sheet, batch.module
        FROM fact_revenue_order revenue_order
        JOIN import_batch batch ON batch.batch_id = revenue_order.import_batch_id
       WHERE revenue_order.order_no = ?
    `, [orderNo]);
    assert.equal(afterOrder.length, 1);
    assert.equal(afterOrder[0].record_uid, beforeOrder[0].record_uid);
    assert.equal(afterOrder[0].stat_date, '2026-06-18');
    assert.equal(afterOrder[0].source_workbook, 'Book3.xlsx');
    assert.equal(afterOrder[0].module, 'june-business-details');
    const [sameNameUserOrder] = await connection.execute(
      'SELECT order_no, import_batch_id FROM fact_revenue_order WHERE order_no = ?',
      [sameNameUserOrderNo],
    );
    assert.equal(sameNameUserOrder.length, 1);
    assert.equal(sameNameUserOrder[0].import_batch_id, null);

    await persistJuneBusinessDetails(connection, payload([order({
      order_no: orderNo,
      stat_date: '2026-06-19',
      sales_amount_yuan: 101,
      price_amount_yuan: 101,
      source_row_hash: 'd'.repeat(64),
    })]));
    const [reimported] = await connection.execute(`
      SELECT COUNT(*) AS row_count, MIN(stat_date) AS stat_date, MIN(sales_amount_yuan) AS amount
        FROM fact_revenue_order
       WHERE order_no = ?
    `, [orderNo]);
    assert.equal(String(reimported[0].row_count), '1');
    assert.equal(reimported[0].stat_date, '2026-06-19');
    assert.equal(String(reimported[0].amount), '101.00');
    const [states] = await connection.execute(`
      SELECT dataset_key FROM business_daily_dataset_state
       WHERE dataset_key IN ('revenue_daily', 'revenue_order')
       ORDER BY dataset_key
    `);
    assert.deepEqual(states.map((row) => row.dataset_key), ['revenue_daily', 'revenue_order']);
    const [computeAfter] = await connection.execute(`
      SELECT record_uid, stat_date, channel_id, staff_id, opening_count, opening_metric_type
        FROM fact_opening_account_daily
       WHERE opening_metric_type = 'external_compute_new_customer'
       ORDER BY record_uid
    `);
    assert.deepEqual(computeAfter, computeBefore);
  } finally {
    await connection.execute('DELETE FROM fact_revenue_order WHERE order_no IN (?, ?)', [orderNo, sameNameUserOrderNo]);
    await connection.end();
  }
});
