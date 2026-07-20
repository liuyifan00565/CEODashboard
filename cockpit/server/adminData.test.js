import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';

import * as XLSX from 'xlsx';

import {
  ADMIN_DATA_SHEET_NAMES,
  ADMIN_DATA_WORKBOOK_SCHEMA,
  WORKBOOK_TEMPLATE_VERSION,
  validateAdminDataWorkbookMatrices,
} from '../src/lib/adminDataWorkbookSchema.js';
import {
  ADMIN_DATA_IMPORT_DAILY_DATASETS,
  CLEAR_CONFIRMATION_TEXT,
  IMPORT_REPLACE_SHEET_TABLES,
  IMPORT_REPLACE_TABLES,
  PRESERVED_DATA_TABLES,
  buildClearTableOrder,
  clearAdminData,
  importAdminDataWorkbook,
} from './adminData.js';
import {
  AdminDataValidationError,
  createAdminDataTemplateBuffer,
  parseAdminDataWorkbook,
  readBinaryRequest,
} from './adminDataWorkbook.js';

function emptyMatrices() {
  return Object.fromEntries(ADMIN_DATA_WORKBOOK_SCHEMA.map((sheet) => [
    sheet.name,
    [sheet.columns.map((column) => column.header)],
  ]));
}

function rowFor(sheetName, values) {
  const sheet = ADMIN_DATA_WORKBOOK_SCHEMA.find((item) => item.name === sheetName);
  return sheet.columns.map((column) => values[column.field] ?? null);
}

function validMatrices() {
  const matrices = emptyMatrices();
  matrices['00_说明'].push(['template_version', WORKBOOK_TEMPLATE_VERSION]);
  return matrices;
}

function addTrial(matrices, overrides = {}) {
  matrices['03_渠道'].push(rowFor('03_渠道', {
    channel_key: 'online', channel_name: '线上', is_enabled: 1,
  }));
  matrices['30_售前试用'].push(rowFor('30_售前试用', {
    trial_code: 'trial-1', customer_code: 'customer-1', customer_name: '客户一',
    channel_key: 'online', trial_start_date: '2026-07-01',
    base_expiry_date: '2026-07-07', current_expiry_date: '2026-07-07',
    total_extension_days: 0, status: 'active', data_origin: 'import',
    ...overrides,
  }));
}

function addExtension(matrices, overrides = {}) {
  matrices['33_试用延期'].push(rowFor('33_试用延期', {
    trial_code: 'trial-1', additional_days: 2,
    previous_expiry_date: '2026-07-07', new_expiry_date: '2026-07-09',
    request_key: 'extension-1', approved_at: '2026-07-01 10:00:00',
    ...overrides,
  }));
}

function workbookFromMatrices(matrices, sheetNames = ADMIN_DATA_SHEET_NAMES) {
  const workbook = XLSX.utils.book_new();
  for (const name of sheetNames) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(matrices[name]), name);
  }
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

function nonEmptyImportWorkbook() {
  const matrices = validMatrices();
  matrices['01_组织'].push(rowFor('01_组织', {
    department_code: 'root',
    department_name: '总部',
    sort_order: 1,
    is_enabled: 1,
  }));
  return workbookFromMatrices(matrices);
}

function mockConnection({
  existingTables = [],
  failOn = null,
  lockAcquired = 1,
  actor = {
    password_hash: 'stored',
    is_enabled: 1,
    must_change_password: 0,
    role_key: 'super_admin',
    can_bulk_import: 1,
    can_clear_data: 1,
  },
} = {}) {
  const calls = [];
  const state = { began: 0, committed: 0, rolledBack: 0, ended: 0 };
  return {
    calls,
    state,
    async execute(sql, params = []) {
      calls.push({ sql, params });
      if (failOn && sql.includes(failOn)) throw new Error('forced write failure');
      if (sql.includes('GET_LOCK')) return [[{ acquired: lockAcquired }], []];
      if (sql.includes('RELEASE_LOCK')) return [[{ released: 1 }], []];
      if (sql.includes('INFORMATION_SCHEMA.TABLES')) {
        return [existingTables.map((name) => ({ TABLE_NAME: name })), []];
      }
      if (sql.includes('FROM dim_user AS u')) return [actor ? [actor] : [], []];
      if (sql.includes('SELECT password_hash FROM dim_user')) return [[{ password_hash: 'stored' }], []];
      if (/^SELECT\s/i.test(sql.trim())) return [[], []];
      if (sql.includes('INSERT INTO admin_audit_log')) return [{ insertId: 99, affectedRows: 1 }, []];
      return [{ affectedRows: 1, insertId: 1 }, []];
    },
    async beginTransaction() {
      calls.push({ sql: 'BEGIN', params: [] });
      state.began += 1;
    },
    async commit() {
      calls.push({ sql: 'COMMIT', params: [] });
      state.committed += 1;
    },
    async rollback() {
      calls.push({ sql: 'ROLLBACK', params: [] });
      state.rolledBack += 1;
    },
    async end() {
      state.ended += 1;
    },
  };
}

function mockDailyCorrectionGateway({
  impact = { batchCount: 0, changeCount: 0, dates: [], datasets: [] },
  supersession = { generation: 1 },
  failSupersede = false,
} = {}) {
  const calls = [];
  return {
    calls,
    async getPendingCorrectionImpact(connection, options) {
      calls.push({ method: 'getPendingCorrectionImpact', options });
      connection.calls?.push({ sql: 'DAILY_CORRECTION_IMPACT', params: [options] });
      return impact;
    },
    async supersedeCorrectionsForDatasets(connection, options) {
      calls.push({ method: 'supersedeCorrectionsForDatasets', options });
      connection.calls?.push({ sql: 'DAILY_CORRECTION_SUPERSEDE', params: [options] });
      if (failSupersede) throw new Error('forced correction supersession failure');
      return supersession;
    },
  };
}

test('template contains exactly 21 required sheets with a valid version marker and empty headers', () => {
  const buffer = createAdminDataTemplateBuffer({ generatedAt: '2026-07-17T00:00:00.000Z' });
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  assert.deepEqual(workbook.SheetNames, ADMIN_DATA_SHEET_NAMES);
  assert.equal(workbook.SheetNames.length, 21);
  assert.ok(workbook.SheetNames.includes('26_交付订单'));
  const infoRows = XLSX.utils.sheet_to_json(workbook.Sheets['00_说明'], { header: 1, defval: null });
  assert.match(String(infoRows.find((row) => row[0] === 'usage')?.[1]), /所有 21 个工作表/);

  const parsed = parseAdminDataWorkbook(buffer);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.templateVersion, WORKBOOK_TEMPLATE_VERSION);
  assert.equal(parsed.rowCounts['00_说明'], 3);
  assert.equal(parsed.rowCounts['26_交付订单'], 0);
  assert.equal(parsed.rowCounts['33_试用延期'], 0);
});

test('full import rejects the downloaded empty template before any replacement write', async () => {
  const connection = mockConnection();
  await assert.rejects(
    importAdminDataWorkbook(createAdminDataTemplateBuffer(), {
      actorUserId: 7,
      connectionFactory: async () => connection,
      dailyCorrectionGateway: mockDailyCorrectionGateway(),
    }),
    (error) => error.code === 'EMPTY_FULL_IMPORT_WORKBOOK'
      && error.statusCode === 400
      && /所有业务 Sheet 不能均为空/.test(error.message)
      && /永久清空全部业务数据/.test(error.message)
      && error.rowCounts?.['00_说明'] === 3,
  );
  assert.equal(connection.state.began, 0);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 0);
  assert.equal(connection.calls.some((call) => call.sql.includes('GET_LOCK')), false);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
  assert.equal(connection.calls.some((call) => call.sql.includes('admin_audit_log')), true);
});

test('validator rejects missing and unknown sheets, version mismatch, and incomplete headers', () => {
  const matrices = validMatrices();
  matrices['00_说明'][1][1] = 'old-version';
  matrices['01_组织'][0].pop();
  matrices['99_未知'] = [['字段']];
  const names = [...ADMIN_DATA_SHEET_NAMES.filter((name) => name !== '33_试用延期'), '99_未知'];
  const result = validateAdminDataWorkbookMatrices(names, matrices);
  const codes = new Set(result.errors.map((error) => error.code));
  assert.equal(result.valid, false);
  assert.ok(codes.has('MISSING_SHEET'));
  assert.ok(codes.has('UNKNOWN_SHEET'));
  assert.ok(codes.has('VERSION_MISMATCH'));
  assert.ok(codes.has('MISSING_COLUMN'));
  assert.ok(result.errors.some((error) => error.code === 'MISSING_SHEET' && /请下载最新版/.test(error.message)));
  assert.ok(result.errors.some((error) => error.code === 'VERSION_MISMATCH' && /已拒绝旧版模板/.test(error.message)));
});

test('validator rejects duplicate natural keys and dangling cross-sheet references', () => {
  const matrices = validMatrices();
  matrices['01_组织'].push(
    rowFor('01_组织', { department_code: 'sales', department_name: '销售部', sort_order: 1, is_enabled: 1 }),
    rowFor('01_组织', { department_code: 'sales', department_name: '重复销售部', sort_order: 2, is_enabled: 1 }),
  );
  matrices['02_人员'].push(rowFor('02_人员', {
    staff_code: 'staff-1',
    staff_name: '张三',
    department_code: 'missing-department',
    is_sales: 1,
    is_delivery: 0,
    is_success: 0,
    is_enabled: 1,
  }));
  const result = validateAdminDataWorkbookMatrices(ADMIN_DATA_SHEET_NAMES, matrices);
  assert.ok(result.errors.some((error) => error.code === 'DUPLICATE_NATURAL_KEY' && error.sheet === '01_组织'));
  assert.ok(result.errors.some((error) => error.code === 'UNKNOWN_REFERENCE' && error.sheet === '02_人员'));
});

test('delivery sheet uses a stable order code and validates its engineer reference', () => {
  const matrices = validMatrices();
  matrices['02_人员'].push(rowFor('02_人员', {
    staff_code: 'engineer-1', staff_name: '实施一',
    is_sales: 0, is_delivery: 1, is_success: 0, is_enabled: 1,
  }));
  matrices['26_交付订单'].push(
    rowFor('26_交付订单', {
      delivery_order_code: 'DELIVERY-001', delivery_date: '2026-07-19',
      engineer_staff_code: 'engineer-1', customer_name: '客户一',
      order_price_yuan: 12800, knowledge_base_configured: 1,
    }),
    rowFor('26_交付订单', {
      delivery_order_code: 'delivery-001', delivery_date: '2026-07-20',
      engineer_staff_code: 'missing-engineer', customer_name: '客户二',
      order_price_yuan: 13800, knowledge_base_configured: 0,
    }),
  );
  const result = validateAdminDataWorkbookMatrices(ADMIN_DATA_SHEET_NAMES, matrices);
  assert.ok(result.errors.some((error) => error.sheet === '26_交付订单' && error.code === 'DUPLICATE_NATURAL_KEY'));
  assert.ok(result.errors.some((error) => error.sheet === '26_交付订单' && error.code === 'UNKNOWN_REFERENCE'));
});

test('delivery sheet survives an XLSX parse round trip with its stable code and business fields', () => {
  const matrices = validMatrices();
  matrices['02_人员'].push(rowFor('02_人员', {
    staff_code: 'engineer-1', staff_name: '实施一',
    is_sales: 0, is_delivery: 1, is_success: 0, is_enabled: 1,
  }));
  matrices['26_交付订单'].push(rowFor('26_交付订单', {
    delivery_order_code: 'DELIVERY-001', delivery_date: '2026-07-19',
    engineer_staff_code: 'engineer-1', customer_name: '客户一',
    order_price_yuan: 12800.25, knowledge_base_configured: 1,
  }));
  const parsed = parseAdminDataWorkbook(workbookFromMatrices(matrices));
  assert.equal(parsed.valid, true, JSON.stringify(parsed.errors));
  assert.deepEqual(parsed.sheets['26_交付订单'][0], {
    __rowNumber: 2,
    delivery_order_code: 'DELIVERY-001',
    delivery_date: '2026-07-19',
    engineer_staff_code: 'engineer-1',
    customer_name: '客户一',
    order_price_yuan: 12800.25,
    knowledge_base_configured: true,
  });
});

test('validator mirrors case-insensitive database keys and enforces schema lengths and decimal precision', () => {
  const matrices = validMatrices();
  matrices['01_组织'].push(
    rowFor('01_组织', { department_code: 'Sales', department_name: '销售部', sort_order: 1, is_enabled: 1 }),
    rowFor('01_组织', { department_code: 'sales', department_name: '重复销售部', sort_order: 2, is_enabled: 1 }),
  );
  matrices['02_人员'].push(rowFor('02_人员', {
    staff_code: 'x'.repeat(51), staff_name: '张三', department_code: 'SALES',
    is_sales: 1, is_delivery: 0, is_success: 0, is_enabled: 1,
  }));
  matrices['12_渠道成本'].push(rowFor('12_渠道成本', {
    year_month: '2026-07', channel_key: 'missing', operations_amount_yuan: 1.001,
    refund_amount_yuan: 0,
  }));
  const result = validateAdminDataWorkbookMatrices(ADMIN_DATA_SHEET_NAMES, matrices);
  assert.ok(result.errors.some((error) => error.code === 'DUPLICATE_NATURAL_KEY' && error.sheet === '01_组织'));
  assert.ok(result.errors.some((error) => error.code === 'INVALID_VALUE' && /长度不能超过 50/.test(error.message)));
  assert.ok(result.errors.some((error) => error.code === 'INVALID_VALUE' && /最多保留 2 位小数/.test(error.message)));
  assert.equal(result.errors.some((error) => error.sheet === '02_人员' && error.code === 'UNKNOWN_REFERENCE'), false);
});

test('parser rejects malformed and oversized binary input', () => {
  assert.throws(() => parseAdminDataWorkbook(Buffer.from('not an xlsx')), AdminDataValidationError);
  assert.throws(
    () => parseAdminDataWorkbook(Buffer.alloc(32), { maxBytes: 16 }),
    (error) => error.code === 'PAYLOAD_TOO_LARGE' && error.statusCode === 413 && /不能超过/.test(error.message),
  );
});

test('streaming upload limit drains the request and returns a 413 error without destroying the socket', async () => {
  const request = new EventEmitter();
  request.headers = {};
  let resumed = false;
  request.resume = () => { resumed = true; };
  request.destroy = () => { throw new Error('request must not be destroyed'); };
  const pending = readBinaryRequest(request, 16);
  request.emit('data', Buffer.alloc(17));
  await assert.rejects(pending, (error) => error.statusCode === 413 && error.code === 'PAYLOAD_TOO_LARGE');
  assert.equal(resumed, true);
});

test('real XLSX date cells preserve local calendar month, date, and time', () => {
  const matrices = validMatrices();
  matrices['01_组织'].push(rowFor('01_组织', {
    department_code: 'sales', department_name: '销售部', sort_order: 1, is_enabled: 1,
  }));
  matrices['03_渠道'].push(rowFor('03_渠道', {
    channel_key: 'online', channel_name: '线上', is_enabled: 1,
  }));
  matrices['10_组织目标'].push(rowFor('10_组织目标', {
    year_month: new Date(2026, 6, 1),
    department_code: 'sales',
    target_amount_yuan: 1,
    target_opening_count: 1,
    target_order_count: 1,
  }));
  matrices['30_售前试用'].push(rowFor('30_售前试用', {
    trial_code: 'trial-1', customer_code: 'customer-1', customer_name: '客户一',
    channel_key: 'online', trial_start_date: new Date(2026, 6, 1),
    base_expiry_date: new Date(2026, 6, 7), current_expiry_date: new Date(2026, 6, 7),
    total_extension_days: 0, status: 'active', data_origin: 'import',
  }));
  matrices['31_试用行为'].push(rowFor('31_试用行为', {
    trial_code: 'trial-1', behavior_type: 'trial_usage',
    behavior_at: new Date(2026, 6, 1, 0, 30, 15),
  }));

  const parsed = parseAdminDataWorkbook(workbookFromMatrices(matrices));
  assert.equal(parsed.sheets['10_组织目标'][0].year_month, '2026-07');
  assert.equal(parsed.sheets['30_售前试用'][0].trial_start_date, '2026-07-01');
  assert.equal(parsed.sheets['31_试用行为'][0].behavior_at, '2026-07-01 00:30:15');
});

test('date and month strings reject trailing text and incomplete dates', () => {
  const matrices = validMatrices();
  matrices['01_组织'].push(rowFor('01_组织', {
    department_code: 'sales', department_name: '销售部', sort_order: 1, is_enabled: 1,
  }));
  matrices['10_组织目标'].push(rowFor('10_组织目标', {
    year_month: '2026-07-extra', department_code: 'sales', target_amount_yuan: 1,
    target_opening_count: 1, target_order_count: 1,
  }));
  matrices['23_开户日报'].push(rowFor('23_开户日报', {
    stat_date: '2026-07', opening_count: 1, opening_metric_type: 'manual',
  }));
  const result = validateAdminDataWorkbookMatrices(ADMIN_DATA_SHEET_NAMES, matrices);
  assert.ok(result.errors.some((error) => error.sheet === '10_组织目标' && error.code === 'INVALID_VALUE'));
  assert.ok(result.errors.some((error) => error.sheet === '23_开户日报' && error.code === 'INVALID_VALUE'));
});

test('extension validator rejects a non-zero trial summary without history rows', () => {
  const matrices = validMatrices();
  addTrial(matrices, { current_expiry_date: '2026-07-08', total_extension_days: 1 });
  const result = validateAdminDataWorkbookMatrices(ADMIN_DATA_SHEET_NAMES, matrices);
  assert.ok(result.errors.some((error) => error.code === 'EXTENSION_SUMMARY_MISMATCH'));
});

test('extension validator requires additional days to equal the UTC date difference', () => {
  const matrices = validMatrices();
  addTrial(matrices, { current_expiry_date: '2026-07-09', total_extension_days: 1 });
  addExtension(matrices, { additional_days: 1 });
  const result = validateAdminDataWorkbookMatrices(ADMIN_DATA_SHEET_NAMES, matrices);
  assert.ok(result.errors.some((error) => error.code === 'INVALID_EXTENSION_DAY_COUNT'));
});

test('extension validator rejects a gap or branch in a trial history', () => {
  const matrices = validMatrices();
  addTrial(matrices, { current_expiry_date: '2026-07-11', total_extension_days: 3 });
  addExtension(matrices);
  addExtension(matrices, {
    additional_days: 1,
    previous_expiry_date: '2026-07-10',
    new_expiry_date: '2026-07-11',
    request_key: 'extension-2',
    approved_at: '2026-07-02 10:00:00',
  });
  const result = validateAdminDataWorkbookMatrices(ADMIN_DATA_SHEET_NAMES, matrices);
  assert.ok(result.errors.some((error) => error.code === 'BROKEN_EXTENSION_CHAIN'));
});

test('extension validator rejects a trial summary that disagrees with valid history rows', () => {
  const matrices = validMatrices();
  addTrial(matrices, { current_expiry_date: '2026-07-10', total_extension_days: 3 });
  addExtension(matrices);
  const result = validateAdminDataWorkbookMatrices(ADMIN_DATA_SHEET_NAMES, matrices);
  assert.ok(result.errors.some((error) => error.code === 'EXTENSION_SUMMARY_MISMATCH'));
});

test('extension validator accepts a continuous two-row history matching the trial summary', () => {
  const matrices = validMatrices();
  addTrial(matrices, { current_expiry_date: '2026-07-12', total_extension_days: 5 });
  addExtension(matrices);
  addExtension(matrices, {
    additional_days: 3,
    previous_expiry_date: '2026-07-09',
    new_expiry_date: '2026-07-12',
    request_key: 'extension-2',
    approved_at: '2026-07-02 10:00:00',
  });
  const result = validateAdminDataWorkbookMatrices(ADMIN_DATA_SHEET_NAMES, matrices);
  assert.equal(result.valid, true, JSON.stringify(result.errors));
});

test('bulk import validates before acquiring the lock', async () => {
  const matrices = validMatrices();
  const buffer = workbookFromMatrices(matrices, ADMIN_DATA_SHEET_NAMES.filter((name) => name !== '33_试用延期'));
  const connection = mockConnection();
  await assert.rejects(
    importAdminDataWorkbook(buffer, { actorUserId: 1, connectionFactory: async () => connection }),
    (error) => error.code === 'WORKBOOK_VALIDATION_FAILED',
  );
  assert.equal(connection.calls.some((call) => call.sql.includes('GET_LOCK')), false);
  assert.equal(connection.calls.some((call) => call.sql.includes('admin_audit_log')), true);
});

test('bulk import uses one connection, one transaction, advisory lock, and no DDL or TRUNCATE', async () => {
  const connection = mockConnection();
  const gateway = mockDailyCorrectionGateway({ supersession: { generation: 8, invalidatedUndoCount: 0 } });
  const matrices = validMatrices();
  matrices['02_人员'].push(rowFor('02_人员', {
    staff_code: 'engineer-1', staff_name: '实施一',
    is_sales: 0, is_delivery: 1, is_success: 0, is_enabled: 1,
  }));
  matrices['26_交付订单'].push(rowFor('26_交付订单', {
    delivery_order_code: 'DELIVERY-001', delivery_date: '2026-07-19',
    engineer_staff_code: 'engineer-1', customer_name: '客户一',
    order_price_yuan: 12800, knowledge_base_configured: 1,
  }));
  const result = await importAdminDataWorkbook(workbookFromMatrices(matrices), {
    actorUserId: 7,
    fileName: 'full.xlsx',
    connectionFactory: async () => connection,
    dailyCorrectionGateway: gateway,
  });
  assert.equal(result.ok, true);
  assert.equal(result.totalRows, 2);
  assert.deepEqual(result.dailyCorrectionSupersession, { generation: 8, invalidatedUndoCount: 0 });
  assert.equal(connection.state.began, 1);
  assert.equal(connection.state.committed, 1);
  assert.equal(connection.state.rolledBack, 0);
  assert.equal(connection.state.ended, 1);
  assert.equal(connection.calls.filter((call) => call.sql.includes('GET_LOCK')).length, 1);
  assert.equal(connection.calls.filter((call) => call.sql.includes('RELEASE_LOCK')).length, 1);
  const lockIndex = connection.calls.findIndex((call) => call.sql.includes('GET_LOCK'));
  const beginIndex = connection.calls.findIndex((call) => call.sql === 'BEGIN');
  const actorCheckIndex = connection.calls.findIndex((call) => call.sql.includes('FROM dim_user AS u'));
  const impactIndex = connection.calls.findIndex((call) => call.sql === 'DAILY_CORRECTION_IMPACT');
  const firstWriteIndex = connection.calls.findIndex((call) => call.sql.startsWith('DELETE FROM'));
  const auditIndex = connection.calls.findIndex((call) => (
    call.sql.includes('INSERT INTO admin_audit_log') && call.params?.[2] === 'success'
  ));
  const supersedeIndex = connection.calls.findIndex((call) => call.sql === 'DAILY_CORRECTION_SUPERSEDE');
  const commitIndex = connection.calls.findIndex((call) => call.sql === 'COMMIT');
  assert.ok(lockIndex < beginIndex);
  assert.ok(beginIndex < actorCheckIndex);
  assert.ok(actorCheckIndex < impactIndex);
  assert.ok(impactIndex < firstWriteIndex);
  assert.ok(firstWriteIndex < auditIndex);
  assert.ok(auditIndex < supersedeIndex);
  assert.ok(supersedeIndex < commitIndex);
  assert.match(connection.calls[actorCheckIndex].sql, /FOR UPDATE/);
  assert.ok(connection.calls.some((call) => call.sql.includes("'bulk_import'") || call.params.includes('bulk_import')));
  assert.equal(connection.calls.some((call) => /\b(TRUNCATE|CREATE|ALTER|DROP)\b/i.test(call.sql)), false);
  for (const [sheet, table] of IMPORT_REPLACE_SHEET_TABLES) {
    assert.ok(ADMIN_DATA_SHEET_NAMES.includes(sheet), `${table} 缺少承载工作表`);
    assert.ok(IMPORT_REPLACE_TABLES.includes(table));
  }
  assert.ok(IMPORT_REPLACE_TABLES.includes('fact_delivery_order'));
  assert.ok(connection.calls.some((call) => call.sql === 'DELETE FROM `fact_delivery_order`'));
  assert.ok(connection.calls.some((call) => call.sql.startsWith('INSERT INTO fact_delivery_order')));
  for (const tableWithoutSheet of [
    'fact_sales_member_monthly',
    'biz_delivery_target_monthly',
    'biz_compute_target_monthly',
  ]) {
    assert.equal(IMPORT_REPLACE_TABLES.includes(tableWithoutSheet), false);
    assert.equal(connection.calls.some((call) => call.sql === `DELETE FROM \`${tableWithoutSheet}\``), false);
  }
  const openingDelete = connection.calls.find((call) => call.sql.startsWith('DELETE FROM `fact_opening_account_daily`'));
  assert.match(openingDelete.sql, /opening_metric_type <> 'external_compute_new_customer'/);
  assert.equal(IMPORT_REPLACE_TABLES.includes('fact_customer_refund'), false);
  assert.equal(connection.calls.some((call) => call.sql === 'DELETE FROM `fact_customer_refund`'), false);
  const orderDelete = connection.calls.find((call) => call.sql.startsWith('DELETE FROM `fact_revenue_order`'));
  assert.match(orderDelete.sql, /source_sheet IS NULL OR source_sheet <> \?/);
  assert.match(orderDelete.sql, /import_batch_id IS NOT NULL/);
  assert.deepEqual(orderDelete.params, ['销售回款表明细']);
  for (const childTable of [
    'fact_presale_trial_extension',
    'fact_presale_trial_assignment',
    'fact_presale_trial_behavior',
  ]) {
    const childDelete = connection.calls.find((call) => call.sql.startsWith(`DELETE FROM \`${childTable}\``));
    assert.match(childDelete.sql, /data_origin <> \?/);
    assert.deepEqual(childDelete.params, ['customer_workbook']);
  }
  const trialDelete = connection.calls.find((call) => call.sql.startsWith('DELETE FROM `fact_presale_trial`'));
  assert.match(trialDelete.sql, /data_origin <> \?/);
  assert.deepEqual(trialDelete.params, ['customer_workbook']);
  assert.deepEqual(gateway.calls[0], {
    method: 'getPendingCorrectionImpact',
    options: { datasets: [...ADMIN_DATA_IMPORT_DAILY_DATASETS] },
  });
  assert.deepEqual(gateway.calls[1], {
    method: 'supersedeCorrectionsForDatasets',
    options: {
      datasets: [...ADMIN_DATA_IMPORT_DAILY_DATASETS],
      source: 'admin_full_import',
      actorUserId: 7,
      auditId: 99,
    },
  });
});

test('bulk import blocks before replacement when unsynchronized daily corrections are not confirmed', async () => {
  const connection = mockConnection();
  const impact = {
    batchCount: 2,
    changeCount: 5,
    dates: ['2026-07-18', '2026-07-19'],
    datasets: ['revenue_daily', 'delivery_order'],
  };
  const gateway = mockDailyCorrectionGateway({ impact });
  await assert.rejects(
    importAdminDataWorkbook(nonEmptyImportWorkbook(), {
      actorUserId: 7,
      connectionFactory: async () => connection,
      dailyCorrectionGateway: gateway,
    }),
    (error) => error.code === 'DAILY_CORRECTIONS_OVERWRITE_CONFIRMATION_REQUIRED'
      && error.statusCode === 409
      && error.details?.requiresOverwriteConfirmation === true
      && error.details?.dailyCorrectionImpact?.changeCount === 5,
  );
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 1);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
  assert.deepEqual(gateway.calls.map((call) => call.method), ['getPendingCorrectionImpact']);
});

test('confirmed full import atomically supersedes daily corrections after the success audit', async () => {
  const connection = mockConnection();
  const gateway = mockDailyCorrectionGateway({
    impact: {
      batchCount: 1,
      changeCount: 3,
      dates: ['2026-07-19'],
      datasets: ['opening_daily'],
    },
    supersession: { generation: 12, invalidatedUndoCount: 3 },
  });
  const workbook = nonEmptyImportWorkbook();
  let overwriteConfirmationToken = '';
  try {
    await importAdminDataWorkbook(workbook, {
      actorUserId: 7,
      connectionFactory: async () => connection,
      dailyCorrectionGateway: gateway,
    });
    assert.fail('expected overwrite confirmation challenge');
  } catch (error) {
    assert.equal(error.code, 'DAILY_CORRECTIONS_OVERWRITE_CONFIRMATION_REQUIRED');
    overwriteConfirmationToken = error.details?.overwriteConfirmationToken || '';
  }
  assert.match(overwriteConfirmationToken, /^[0-9a-f]{64}$/);
  const result = await importAdminDataWorkbook(workbook, {
    actorUserId: 7,
    connectionFactory: async () => connection,
    confirmOverwriteCorrections: true,
    overwriteConfirmationToken,
    dailyCorrectionGateway: gateway,
  });
  assert.equal(result.ok, true);
  assert.equal(result.dailyCorrectionImpact.changeCount, 3);
  assert.equal(result.correctionOverwriteConfirmed, true);
  assert.deepEqual(result.dailyCorrectionSupersession, { generation: 12, invalidatedUndoCount: 3 });
  assert.equal(connection.state.committed, 1);
  const auditIndex = connection.calls.findIndex((call) => (
    call.sql.includes('INSERT INTO admin_audit_log') && call.params?.[2] === 'success'
  ));
  const supersedeIndex = connection.calls.findIndex((call) => call.sql === 'DAILY_CORRECTION_SUPERSEDE');
  assert.ok(auditIndex < supersedeIndex);
  const audit = connection.calls[auditIndex];
  const auditMetadata = JSON.parse(audit.params[5]);
  assert.equal(auditMetadata.correctionOverwriteConfirmed, true);
  assert.equal(auditMetadata.dailyCorrectionImpact.changeCount, 3);
});

test('full import rejects a confirmation token when pending corrections change before the retry', async () => {
  const connection = mockConnection();
  const impacts = [
    {
      batchCount: 1, changeCount: 1, dates: ['2026-07-18'], datasets: ['opening_daily'],
      generations: { opening_daily: '4' }, confirmationToken: 'a'.repeat(64),
    },
    {
      batchCount: 2, changeCount: 2, dates: ['2026-07-18', '2026-07-19'],
      datasets: ['opening_daily'], generations: { opening_daily: '5' },
      confirmationToken: 'b'.repeat(64),
    },
  ];
  const gateway = {
    calls: [],
    async getPendingCorrectionImpact() {
      this.calls.push('impact');
      return impacts.shift();
    },
    async supersedeCorrectionsForDatasets() {
      this.calls.push('supersede');
      return { supersededBatchCount: 0, supersededItemCount: 0 };
    },
  };
  const workbook = nonEmptyImportWorkbook();
  let staleToken = '';
  await assert.rejects(
    importAdminDataWorkbook(workbook, {
      actorUserId: 7,
      connectionFactory: async () => connection,
      dailyCorrectionGateway: gateway,
    }),
    (error) => {
      staleToken = error.details?.overwriteConfirmationToken || '';
      return error.code === 'DAILY_CORRECTIONS_OVERWRITE_CONFIRMATION_REQUIRED';
    },
  );
  assert.match(staleToken, /^[0-9a-f]{64}$/);
  await assert.rejects(
    importAdminDataWorkbook(workbook, {
      actorUserId: 7,
      connectionFactory: async () => connection,
      confirmOverwriteCorrections: true,
      overwriteConfirmationToken: staleToken,
      dailyCorrectionGateway: gateway,
    }),
    (error) => error.code === 'DAILY_CORRECTIONS_OVERWRITE_CONFIRMATION_REQUIRED'
      && error.details?.dailyCorrectionImpact?.changeCount === 2
      && error.details?.overwriteConfirmationToken !== staleToken,
  );
  assert.deepEqual(gateway.calls, ['impact', 'impact']);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 2);
});

test('daily correction supersession failure rolls back the imported data and success audit', async () => {
  const connection = mockConnection();
  const gateway = mockDailyCorrectionGateway({ failSupersede: true });
  await assert.rejects(
    importAdminDataWorkbook(nonEmptyImportWorkbook(), {
      actorUserId: 7,
      connectionFactory: async () => connection,
      dailyCorrectionGateway: gateway,
    }),
    /forced correction supersession failure/,
  );
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 1);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), true);
  assert.deepEqual(gateway.calls.map((call) => call.method), [
    'getPendingCorrectionImpact',
    'supersedeCorrectionsForDatasets',
  ]);
});

test('bulk import transaction rechecks the actor and fails closed after privilege changes', async () => {
  const baseActor = {
    password_hash: 'stored',
    is_enabled: 1,
    must_change_password: 0,
    role_key: 'super_admin',
    can_bulk_import: 1,
    can_clear_data: 1,
  };
  const revokedActors = [
    { ...baseActor, can_bulk_import: 0 },
    { ...baseActor, can_bulk_import: '1' },
    { ...baseActor, role_key: 'admin' },
    { ...baseActor, is_enabled: 0 },
    { ...baseActor, must_change_password: 1 },
  ];
  for (const actor of revokedActors) {
    const connection = mockConnection({ actor });
    await assert.rejects(
      importAdminDataWorkbook(nonEmptyImportWorkbook(), {
        actorUserId: 7,
        connectionFactory: async () => connection,
        dailyCorrectionGateway: mockDailyCorrectionGateway(),
      }),
      (error) => error.code === 'ADMIN_PERMISSION_REVOKED' && error.statusCode === 403,
    );
    assert.equal(connection.state.began, 1);
    assert.equal(connection.state.committed, 0);
    assert.equal(connection.state.rolledBack, 1);
    assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
    const permissionCheck = connection.calls.find((call) => call.sql.includes('FROM dim_user AS u'));
    assert.match(permissionCheck.sql, /r\.role_key = u\.role/);
    assert.doesNotMatch(permissionCheck.sql, /role_id/);
  }
});

test('workbook cannot impersonate externally synchronized opening rows', () => {
  const matrices = validMatrices();
  matrices['23_开户日报'].push(rowFor('23_开户日报', {
    stat_date: '2026-07-01', opening_count: 1,
    opening_metric_type: 'external_compute_new_customer',
  }));
  const result = validateAdminDataWorkbookMatrices(ADMIN_DATA_SHEET_NAMES, matrices);
  assert.ok(result.errors.some((error) => error.code === 'RESERVED_VALUE' && error.sheet === '23_开户日报'));

  matrices['23_开户日报'].push(rowFor('23_开户日报', {
    stat_date: '2026-07-02', opening_count: 1,
    opening_metric_type: 'ＥＸＴＥＲＮＡＬ＿ＣＯＭＰＵＴＥ＿ＮＥＷ＿ＣＵＳＴＯＭＥＲ',
  }));
  const widthVariant = validateAdminDataWorkbookMatrices(ADMIN_DATA_SHEET_NAMES, matrices);
  assert.ok(widthVariant.errors.some((error) => error.code === 'RESERVED_VALUE' && error.sheet === '23_开户日报'));
});

test('bulk import rolls back all writes and records failure when any table write fails', async () => {
  const connection = mockConnection({ failOn: 'DELETE FROM `fact_revenue_order`' });
  await assert.rejects(
    importAdminDataWorkbook(nonEmptyImportWorkbook(), {
      actorUserId: 7,
      connectionFactory: async () => connection,
      dailyCorrectionGateway: mockDailyCorrectionGateway(),
    }),
    /forced write failure/,
  );
  assert.equal(connection.state.began, 1);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 1);
  assert.equal(connection.calls.filter((call) => call.sql.includes('admin_audit_log')).length, 1);
  const audit = connection.calls.find((call) => call.sql.includes('admin_audit_log'));
  assert.ok(audit.params.includes('failed'));
});

test('clear removes only business facts and targets while preserving compute, master data, audit, and unknown tables', () => {
  const existing = [
    'fact_compute_usage_daily',
    'fact_compute_future_snapshot',
    'fact_revenue_daily',
    'biz_compute_target_monthly',
    'fact_ai_interaction',
    'dim_department',
    ...PRESERVED_DATA_TABLES,
    'customer_private_table',
  ];
  const order = buildClearTableOrder(existing);
  assert.equal(order.includes('fact_compute_usage_daily'), false);
  assert.equal(order.includes('fact_compute_future_snapshot'), false);
  assert.ok(order.includes('fact_revenue_daily'));
  assert.equal(order.includes('biz_compute_target_monthly'), false);
  assert.equal(order.includes('fact_ai_interaction'), false);
  assert.equal(order.includes('dim_department'), false);
  assert.equal(order.some((table) => PRESERVED_DATA_TABLES.includes(table)), false);
  assert.equal(order.includes('customer_private_table'), false);
});

test('clear verifies current password, deletes only allowlisted tables in one transaction, and never audits plaintext password', async () => {
  const existingTables = [
    'fact_presale_trial_extension',
    'fact_presale_trial',
    'fact_compute_usage_daily',
    'fact_opening_account_daily',
    'fact_revenue_daily',
    'biz_compute_target_monthly',
    'dim_staff',
    'dim_department',
    'dim_user',
    'admin_audit_log',
  ];
  const connection = mockConnection({ existingTables });
  const dailyCorrectionGateway = mockDailyCorrectionGateway();
  let verifiedInput = null;
  const result = await clearAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: CLEAR_CONFIRMATION_TEXT,
    connectionFactory: async () => connection,
    passwordVerifier: async (password, stored) => {
      const lockIndex = connection.calls.findIndex((call) => call.sql.includes('GET_LOCK'));
      const beginIndex = connection.calls.findIndex((call) => call.sql === 'BEGIN');
      const actorCheckIndex = connection.calls.findIndex((call) => call.sql.includes('FROM dim_user AS u'));
      assert.ok(lockIndex < beginIndex);
      assert.ok(beginIndex < actorCheckIndex);
      assert.match(connection.calls[actorCheckIndex].sql, /FOR UPDATE/);
      assert.equal(connection.calls.some((call) => call.sql.includes('INFORMATION_SCHEMA.TABLES')), false);
      verifiedInput = { password, stored };
      return true;
    },
    dailyCorrectionGateway,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(verifiedInput, { password: 'Secret-123', stored: 'stored' });
  assert.equal(connection.state.began, 1);
  assert.equal(connection.state.committed, 1);
  assert.equal(connection.state.rolledBack, 0);
  const deletes = connection.calls.filter((call) => call.sql.startsWith('DELETE FROM')).map((call) => call.sql);
  assert.equal(deletes.some((sql) => sql.includes('fact_compute_usage_daily')), false);
  assert.equal(deletes.some((sql) => sql.includes('biz_compute_target_monthly')), false);
  assert.equal(deletes.some((sql) => sql.includes('dim_staff')), false);
  const openingDelete = connection.calls.find((call) => call.sql.startsWith('DELETE FROM `fact_opening_account_daily`'));
  assert.match(openingDelete.sql, /opening_metric_type <> \?/);
  assert.deepEqual(openingDelete.params, ['external_compute_new_customer']);
  assert.equal(deletes.some((sql) => sql.includes('dim_user')), false);
  assert.equal(JSON.stringify(connection.calls).includes('Secret-123'), false);
  assert.equal(connection.calls.some((call) => /\b(TRUNCATE|CREATE|ALTER|DROP)\b/i.test(call.sql)), false);
  assert.equal(connection.calls.some((call) => /SELECT COALESCE\(MAX\(id\)/i.test(call.sql)), false);
  assert.equal(dailyCorrectionGateway.calls.length, 1);
  assert.deepEqual(dailyCorrectionGateway.calls[0].options.datasets, ADMIN_DATA_IMPORT_DAILY_DATASETS);
  const auditIndex = connection.calls.findIndex((call) => call.sql.includes('admin_audit_log'));
  const supersedeIndex = connection.calls.findIndex((call) => call.sql === 'DAILY_CORRECTION_SUPERSEDE');
  const commitIndex = connection.calls.findIndex((call) => call.sql === 'COMMIT');
  assert.ok(auditIndex < supersedeIndex && supersedeIndex < commitIndex);
});

test('clear rolls back all deletes when daily correction invalidation fails', async () => {
  const connection = mockConnection({ existingTables: ['fact_revenue_daily'] });
  await assert.rejects(clearAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: CLEAR_CONFIRMATION_TEXT,
    connectionFactory: async () => connection,
    passwordVerifier: async () => true,
    dailyCorrectionGateway: mockDailyCorrectionGateway({ failSupersede: true }),
  }), /forced correction supersession failure/);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 1);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM `fact_revenue_daily`')), true);
});

test('clear transaction rechecks clear privilege before password verification or table enumeration', async () => {
  const connection = mockConnection({
    existingTables: ['fact_revenue_daily'],
    actor: {
      password_hash: 'stored',
      is_enabled: 1,
      must_change_password: 0,
      role_key: 'super_admin',
      can_bulk_import: 1,
      can_clear_data: 0,
    },
  });
  let passwordVerified = false;
  await assert.rejects(clearAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: CLEAR_CONFIRMATION_TEXT,
    connectionFactory: async () => connection,
    passwordVerifier: async () => {
      passwordVerified = true;
      return true;
    },
  }), (error) => error.code === 'ADMIN_PERMISSION_REVOKED' && error.statusCode === 403);
  assert.equal(passwordVerified, false);
  assert.equal(connection.state.began, 1);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 1);
  assert.equal(connection.calls.some((call) => call.sql.includes('INFORMATION_SCHEMA.TABLES')), false);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
});

test('clear rollback covers every delete when a write fails', async () => {
  const connection = mockConnection({
    existingTables: ['fact_revenue_daily', 'biz_target_monthly'],
    failOn: 'DELETE FROM `biz_target_monthly`',
  });
  await assert.rejects(clearAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: CLEAR_CONFIRMATION_TEXT,
    connectionFactory: async () => connection,
    passwordVerifier: async () => true,
  }), /forced write failure/);
  assert.equal(connection.state.began, 1);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 1);
  assert.equal(connection.calls.filter((call) => call.sql.includes('admin_audit_log')).length, 1);
});
