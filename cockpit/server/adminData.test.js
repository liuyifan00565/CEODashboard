import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { inspect } from 'node:util';

import * as XLSX from 'xlsx';

import {
  ADMIN_DATA_SHEET_NAMES,
  ADMIN_DATA_WORKBOOK_SCHEMA,
  WORKBOOK_TEMPLATE_VERSION,
  validateAdminDataWorkbookMatrices,
} from '../src/lib/adminDataWorkbookSchema.js';
import {
  ADMIN_DATA_IMPORT_DAILY_DATASETS,
  CLEAR_ALL_CONFIRMATION_TEXT,
  CLEAR_CONFIRMATION_TEXT,
  IMPORT_REPLACE_SHEET_TABLES,
  IMPORT_REPLACE_TABLES,
  clearAllAdminData,
  clearAdminData,
  handleAdminDataClearAllPreviewRequest,
  handleAdminDataClearAllRequest,
  handleAdminDataClearPreviewRequest,
  handleAdminDataClearRequest,
  importAdminDataWorkbook,
  previewClearAllAdminData,
  previewAdminDataClear,
} from './adminData.js';
import {
  AdminDataValidationError,
  createAdminDataTemplateBuffer,
  parseAdminDataWorkbook,
  readBinaryRequest,
} from './adminDataWorkbook.js';
import { EXTERNAL_OPENING_METRIC_TYPES, LEGACY_OPENING_TYPE } from './openingMetricTypes.js';

test('keeps scoped and permanent clear operations as distinct contracts', () => {
  const source = readFileSync(new URL('./adminData.js', import.meta.url), 'utf8');
  assert.equal(CLEAR_CONFIRMATION_TEXT, '清除所选业务数据');
  assert.equal(CLEAR_ALL_CONFIRMATION_TEXT, '清空全部业务数据');
  assert.match(source, /export async function clearAdminData\(/);
  assert.match(source, /export async function clearAllAdminData\(/);
  assert.match(source, /actionType: 'clear_all_business_data'/);
  assert.match(source, /source: 'admin_clear_all'/);
});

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

function nonEmptyImportWorkbook(grossAmount = 1) {
  const matrices = validMatrices();
  matrices['01_组织'].push(rowFor('01_组织', {
    department_code: 'root',
    department_name: '总部',
    sort_order: 1,
    is_enabled: 1,
  }));
  matrices['20_公司月回款'].push(rowFor('20_公司月回款', {
    year_month: '2026-06',
    record_level: 'total',
    gross_amount_yuan: grossAmount,
    refund_amount_yuan: 0,
  }));
  return workbookFromMatrices(matrices);
}

function partialPlanImportWorkbook() {
  const matrices = validMatrices();
  matrices['01_组织'].push(rowFor('01_组织', {
    department_code: 'root', department_name: '总部', sort_order: 1, is_enabled: 1,
  }));
  matrices['03_渠道'].push(rowFor('03_渠道', {
    channel_key: 'online', channel_name: '线上', is_enabled: 1,
  }));
  matrices['10_组织目标'].push(rowFor('10_组织目标', {
    year_month: '2026-08', department_code: 'root', target_amount_yuan: 100,
    target_opening_count: 1, target_order_count: 2,
  }));
  matrices['12_渠道成本'].push(rowFor('12_渠道成本', {
    year_month: '2026-08', channel_key: 'online', operations_amount_yuan: 30,
    refund_amount_yuan: 0,
  }));
  matrices['13_人力成本'].push(rowFor('13_人力成本', {
    year_month: '2026-08', cost_type: 'sales', department_code: 'root', amount_yuan: 40,
  }));
  return workbookFromMatrices(matrices);
}

function staffOnlyImportWorkbook() {
  const matrices = validMatrices();
  matrices['01_组织'].push(rowFor('01_组织', {
    department_code: 'root', department_name: '总部', sort_order: 1, is_enabled: 1,
  }));
  matrices['02_人员'].push(rowFor('02_人员', {
    staff_code: 'staff-new', staff_name: '新人员', department_code: 'root',
    is_sales: 1, is_delivery: 0, is_success: 0, is_enabled: 1,
  }));
  return workbookFromMatrices(matrices);
}

function mockConnection({
  existingTables = [],
  tableRowCounts = {},
  futureRowCounts = {},
  planRowsByTable = {},
  managedRowsByTable = {},
  protectedMasterRows = {
    departments: [{ department_id: 10, department_code: 'root' }],
    channels: [{ channel_id: 20, channel_key: 'online' }],
    sources: [],
  },
  failOn = null,
  failAudit = false,
  businessError = new Error('forced write failure'),
  auditError = new Error('forced audit failure'),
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
      if (failOn && sql.includes(failOn)) throw businessError;
      if (sql.includes('GET_LOCK')) return [[{ acquired: lockAcquired }], []];
      if (sql.includes('RELEASE_LOCK')) return [[{ released: 1 }], []];
      if (/information_schema\.tables/i.test(sql)) {
        return [existingTables.map((name) => ({ table_name: name })), []];
      }
      const planStateTable = sql.match(/SELECT[\s\S]+FROM ((?:biz_target|biz_channel_cost|biz_labor_cost)_monthly)[\s\S]+FOR UPDATE/i)?.[1];
      if (planStateTable) return [planRowsByTable[planStateTable] ?? [], []];
      const managedStateTable = sql.match(/FROM (dim_staff|dim_product_version)[\s\S]+FOR UPDATE/i)?.[1];
      if (managedStateTable) return [managedRowsByTable[managedStateTable] ?? [], []];
      const countedTable = sql.match(/SELECT COUNT\(\*\) AS row_count FROM ([a-zA-Z0-9_]+)/i)?.[1];
      if (countedTable) {
        const rows = sql.includes('year_month > ?')
          ? futureRowCounts[countedTable]
          : tableRowCounts[countedTable];
        return [[{ row_count: Number(rows || 0) }], []];
      }
      if (sql.includes('FROM dim_user AS u')) return [actor ? [actor] : [], []];
      if (sql.includes('SELECT department_id, department_code FROM dim_department')) {
        return [protectedMasterRows.departments ?? [], []];
      }
      if (sql.includes('SELECT channel_id, channel_key FROM dim_channel')) {
        return [protectedMasterRows.channels ?? [], []];
      }
      if (sql.includes('SELECT source_id, source_code FROM dim_channel_source')) {
        return [protectedMasterRows.sources ?? [], []];
      }
      if (sql.includes('SELECT password_hash FROM dim_user')) return [[{ password_hash: 'stored' }], []];
      if (/^SELECT\s/i.test(sql.trim())) return [[], []];
      if (sql.includes('INSERT INTO admin_audit_log')) {
        if (failAudit) throw auditError;
        return [{ insertId: 99, affectedRows: 1 }, []];
      }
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

function mockJsonResponse() {
  return {
    headersSent: false,
    headers: {},
    statusCode: null,
    payload: null,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    writeHead(statusCode) {
      this.headersSent = true;
      this.statusCode = statusCode;
    },
    end(body) {
      this.payload = JSON.parse(body);
    },
  };
}

test('template contains exactly 23 required sheets with a valid version marker and empty headers', () => {
  const buffer = createAdminDataTemplateBuffer({ generatedAt: '2026-07-17T00:00:00.000Z' });
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  assert.deepEqual(workbook.SheetNames, ADMIN_DATA_SHEET_NAMES);
  assert.equal(workbook.SheetNames.length, 23);
  assert.ok(workbook.SheetNames.includes('26_交付订单'));
  assert.ok(workbook.SheetNames.includes('14_算力用量日报'));
  assert.ok(workbook.SheetNames.includes('15_算力开户回补'));
  const infoRows = XLSX.utils.sheet_to_json(workbook.Sheets['00_说明'], { header: 1, defval: null });
  assert.match(String(infoRows.find((row) => row[0] === 'usage')?.[1]), /所有 23 个工作表/);
  assert.match(String(infoRows.find((row) => row[0] === 'usage')?.[1]), /01_组织、03_渠道、04_渠道来源仅用于引用/);
  assert.match(String(infoRows.find((row) => row[0] === 'usage')?.[1]), /02_人员、05_产品版本按稳定编码维护，工作簿缺失项会停用/);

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
      && /所有可写 Sheet 不能均为空/.test(error.message)
      && /只读引用 Sheet 不计入恢复数据/.test(error.message)
      && /独立清除入口/.test(error.message)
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

test('full workbook cutoff allows future targets and costs but rejects future monthly actuals', () => {
  const matrices = validMatrices();
  matrices['01_组织'].push(rowFor('01_组织', {
    department_code: 'sales', department_name: '销售部', sort_order: 1, is_enabled: 1,
  }));
  matrices['03_渠道'].push(rowFor('03_渠道', {
    channel_key: 'online', channel_name: '线上', is_enabled: 1,
  }));
  matrices['10_组织目标'].push(rowFor('10_组织目标', {
    year_month: '2026-12', department_code: 'sales', target_amount_yuan: 100,
    target_opening_count: 10, target_order_count: 5,
  }));
  matrices['12_渠道成本'].push(rowFor('12_渠道成本', {
    year_month: '2026-12', channel_key: 'online', operations_amount_yuan: 30,
    refund_amount_yuan: 0,
  }));
  matrices['13_人力成本'].push(rowFor('13_人力成本', {
    year_month: '2026-12', cost_type: 'sales', department_code: 'sales', amount_yuan: 20,
  }));
  matrices['11_组织实际'].push(rowFor('11_组织实际', {
    year_month: '2026-08', department_code: 'sales', channel_key: 'online',
    recovered_amount_yuan: 100, actual_opening_count: 10, order_count: 5,
  }));
  matrices['20_公司月回款'].push(rowFor('20_公司月回款', {
    year_month: '2026-08', record_level: 'total', gross_amount_yuan: 100,
    refund_amount_yuan: 0,
  }));

  const result = validateAdminDataWorkbookMatrices(ADMIN_DATA_SHEET_NAMES, matrices, {
    reportingDate: '2026-07-19',
  });

  assert.equal(result.errors.some((error) => ['10_组织目标', '12_渠道成本', '13_人力成本'].includes(error.sheet)
    && error.code === 'ACTUAL_MONTH_AFTER_REPORTING_CUTOFF'), false);
  assert.deepEqual(
    result.errors
      .filter((error) => error.code === 'ACTUAL_MONTH_AFTER_REPORTING_CUTOFF')
      .map((error) => error.sheet),
    ['11_组织实际', '20_公司月回款'],
  );
  assert.ok(result.errors.every((error) => !['10_组织目标', '12_渠道成本', '13_人力成本'].includes(error.sheet)));
  assert.match(
    result.errors.find((error) => error.sheet === '11_组织实际').message,
    /北京时间报告截止日 2026-07-19（D-1）.*实际月份最多为 2026-07/,
  );
});

test('full workbook cutoff rejects D0 and future dates in sheets 21 through 26', () => {
  const matrices = validMatrices();
  matrices['02_人员'].push(rowFor('02_人员', {
    staff_code: 'engineer-1', staff_name: '实施一', is_sales: 0, is_delivery: 1,
    is_success: 0, is_enabled: 1,
  }));
  matrices['05_产品版本'].push(rowFor('05_产品版本', {
    version_key: 'standard', version_name: '标准版', standard_price_yuan: 100,
    sort_order: 1, is_trial: 0, is_enabled: 1,
  }));
  matrices['21_自营订单'].push(rowFor('21_自营订单', {
    stat_date: '2026-07-20', order_no: 'ORDER-1', sales_amount_yuan: 100,
    price_amount_yuan: 100, refund_amount_yuan: 0, order_type: 'new',
  }));
  matrices['22_回款日报'].push(rowFor('22_回款日报', {
    stat_date: '2026-07-20', order_type: 'new', recovered_amount_yuan: 100,
    actual_opening_count: 1, order_count: 1,
  }));
  matrices['23_开户日报'].push(rowFor('23_开户日报', {
    stat_date: '2026-07-20', opening_count: 1, opening_metric_type: 'manual',
  }));
  matrices['24_版本销售'].push(rowFor('24_版本销售', {
    stat_date: '2026-07-20', version_key: 'standard', units: 1, recovered_amount_yuan: 100,
  }));
  matrices['25_续费日报'].push(rowFor('25_续费日报', {
    stat_date: '2026-07-20', due_count: 1, renewed_count: 1, renewal_amount_yuan: 100,
  }));
  matrices['26_交付订单'].push(rowFor('26_交付订单', {
    delivery_order_code: 'DELIVERY-1', delivery_date: '2026-07-20',
    engineer_staff_code: 'engineer-1', order_price_yuan: 100, knowledge_base_configured: 1,
  }));

  const result = validateAdminDataWorkbookMatrices(ADMIN_DATA_SHEET_NAMES, matrices, {
    reportingDate: '2026-07-19',
  });
  const futureFactErrors = result.errors.filter((error) => error.code === 'FACT_DATE_AFTER_REPORTING_CUTOFF');

  assert.deepEqual(futureFactErrors.map((error) => error.sheet), [
    '21_自营订单',
    '22_回款日报',
    '23_开户日报',
    '24_版本销售',
    '25_续费日报',
    '26_交付订单',
  ]);
  assert.ok(futureFactErrors.every((error) => /晚于北京时间报告截止日 2026-07-19（D-1）/.test(error.message)));
});

test('presale cutoff allows future expiry plans but rejects future occurred events', () => {
  const matrices = validMatrices();
  matrices['02_人员'].push(rowFor('02_人员', {
    staff_code: 'owner-1', staff_name: '负责人一', is_sales: 1, is_delivery: 0,
    is_success: 0, is_enabled: 1,
  }));
  addTrial(matrices, {
    account_opened_date: '2026-07-20',
    trial_start_date: '2026-07-20',
    base_expiry_date: '2026-08-01',
    current_expiry_date: '2026-08-05',
    total_extension_days: 4,
    first_login_at: '2026-07-20 09:00:00',
  });
  matrices['31_试用行为'].push(rowFor('31_试用行为', {
    trial_code: 'trial-1', behavior_type: 'trial_usage', behavior_at: '2026-07-20 09:30:00',
  }));
  matrices['32_试用归属'].push(rowFor('32_试用归属', {
    trial_code: 'trial-1', channel_key: 'online', staff_code: 'owner-1',
    assigned_at: '2026-07-20 08:00:00',
  }));
  addExtension(matrices, {
    additional_days: 4,
    previous_expiry_date: '2026-08-01',
    new_expiry_date: '2026-08-05',
    approved_at: '2026-07-20 10:00:00',
  });

  const result = validateAdminDataWorkbookMatrices(ADMIN_DATA_SHEET_NAMES, matrices, {
    reportingDate: '2026-07-19',
  });
  const dateErrors = result.errors.filter((error) => error.code === 'FACT_DATE_AFTER_REPORTING_CUTOFF');
  const eventErrors = result.errors.filter((error) => error.code === 'FACT_EVENT_AFTER_REPORTING_CUTOFF');

  assert.deepEqual(dateErrors.map((error) => [error.sheet, error.column]), [
    ['30_售前试用', '开户日期'],
    ['30_售前试用', '试用开始日期'],
  ]);
  assert.deepEqual(eventErrors.map((error) => [error.sheet, error.column]), [
    ['30_售前试用', '首次登录时间'],
    ['31_试用行为', '行为时间'],
    ['32_试用归属', '接手时间'],
    ['33_试用延期', '批准时间'],
  ]);
  assert.equal(result.errors.some((error) => ['原始到期日期', '当前到期日期', '延期前到期日', '延期后到期日'].includes(error.column)), false);
});

test('presale cutoff accepts occurred events on the reporting date and future expiry dates', () => {
  const matrices = validMatrices();
  addTrial(matrices, {
    account_opened_date: '2026-07-19',
    trial_start_date: '2026-07-19',
    base_expiry_date: '2026-08-01',
    current_expiry_date: '2026-08-01',
    first_login_at: '2026-07-19 23:59:59',
  });

  const result = validateAdminDataWorkbookMatrices(ADMIN_DATA_SHEET_NAMES, matrices, {
    reportingDate: '2026-07-19',
  });

  assert.equal(result.valid, true, JSON.stringify(result.errors));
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
  assert.ok(connection.calls.some((call) => call.sql === 'DELETE FROM fact_delivery_order'));
  assert.ok(connection.calls.some((call) => call.sql.startsWith('INSERT INTO fact_delivery_order')));
  for (const tableWithoutSheet of ['biz_delivery_target_monthly']) {
    assert.equal(IMPORT_REPLACE_TABLES.includes(tableWithoutSheet), false);
    assert.equal(connection.calls.some((call) => call.sql === `DELETE FROM ${tableWithoutSheet}`), false);
  }
  const openingDelete = connection.calls.find((call) => call.sql.startsWith('DELETE FROM fact_opening_account_daily'));
  assert.match(openingDelete.sql, /opening_metric_type NOT IN \(\?, \?, \?, \?\)/);
  assert.deepEqual(openingDelete.params, [...EXTERNAL_OPENING_METRIC_TYPES]);
  assert.equal(IMPORT_REPLACE_TABLES.includes('fact_customer_refund'), false);
  assert.equal(connection.calls.some((call) => call.sql === 'DELETE FROM fact_customer_refund'), false);
  const orderDelete = connection.calls.find((call) => call.sql.startsWith('DELETE FROM fact_revenue_order'));
  assert.match(orderDelete.sql, /source_sheet IS NULL OR source_sheet <> \?/);
  assert.match(orderDelete.sql, /import_batch_id IS NOT NULL/);
  assert.deepEqual(orderDelete.params, ['销售回款表明细']);
  for (const childTable of [
    'fact_presale_trial_extension',
    'fact_presale_trial_assignment',
    'fact_presale_trial_behavior',
  ]) {
    const childDelete = connection.calls.find((call) => call.sql.startsWith(`DELETE FROM ${childTable}`));
    assert.match(childDelete.sql, /data_origin <> \?/);
    assert.deepEqual(childDelete.params, ['customer_workbook']);
  }
  const trialDelete = connection.calls.find((call) => /^DELETE FROM fact_presale_trial(\s|$)/.test(call.sql));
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

test('compute usage daily sheet backfills only the dates it lists', async () => {
  const connection = mockConnection();
  const gateway = mockDailyCorrectionGateway({ supersession: { generation: 1 } });
  const matrices = validMatrices();
  matrices['14_算力用量日报'].push(
    rowFor('14_算力用量日报', { stat_date: '2026-06-01', usage_points: 100 }),
    rowFor('14_算力用量日报', { stat_date: '2026-06-02', usage_points: 200 }),
  );
  const result = await importAdminDataWorkbook(workbookFromMatrices(matrices), {
    actorUserId: 7,
    connectionFactory: async () => connection,
    dailyCorrectionGateway: gateway,
  });
  assert.equal(result.ok, true);
  assert.equal(result.skippedSheets.includes('14_算力用量日报'), false);
  const usageDelete = connection.calls.find((call) => call.sql.startsWith('DELETE FROM fact_compute_usage_daily'));
  assert.ok(usageDelete);
  assert.match(usageDelete.sql, /stat_date IN \(\?, \?\)/);
  assert.deepEqual(usageDelete.params, ['2026-06-01', '2026-06-02']);
  assert.equal(connection.calls.filter((call) => call.sql.startsWith('INSERT INTO fact_compute_usage_daily')).length, 2);
});

test('compute usage daily sheet accepts BIGINT-range point values beyond INT_MAX', async () => {
  const connection = mockConnection();
  const gateway = mockDailyCorrectionGateway({ supersession: { generation: 1 } });
  const matrices = validMatrices();
  matrices['14_算力用量日报'].push(
    rowFor('14_算力用量日报', { stat_date: '2026-06-01', capacity_points: 2795674809, pool_points: 2795674809 }),
  );
  const result = await importAdminDataWorkbook(workbookFromMatrices(matrices), {
    actorUserId: 7,
    connectionFactory: async () => connection,
    dailyCorrectionGateway: gateway,
  });
  assert.equal(result.ok, true);
  const usageInsert = connection.calls.find((call) => call.sql.startsWith('INSERT INTO fact_compute_usage_daily'));
  assert.ok(usageInsert.params.includes(2795674809));
});

test('compute usage daily and opening backfill sheets are skipped entirely when blank', async () => {
  const connection = mockConnection();
  const gateway = mockDailyCorrectionGateway({ supersession: { generation: 1 } });
  const result = await importAdminDataWorkbook(nonEmptyImportWorkbook(), {
    actorUserId: 7,
    connectionFactory: async () => connection,
    dailyCorrectionGateway: gateway,
  });
  assert.equal(result.ok, true);
  assert.ok(result.skippedSheets.includes('14_算力用量日报'));
  assert.ok(result.skippedSheets.includes('15_算力开户回补'));
  assert.equal(connection.calls.some((call) => call.sql.includes('fact_compute')), false);
});

test('compute opening backfill sheet scopes its delete to the legacy opening type and the given dates', async () => {
  const connection = mockConnection();
  const gateway = mockDailyCorrectionGateway({ supersession: { generation: 1 } });
  const matrices = validMatrices();
  matrices['15_算力开户回补'].push(rowFor('15_算力开户回补', { stat_date: '2026-06-01', opening_count: 5 }));
  const result = await importAdminDataWorkbook(workbookFromMatrices(matrices), {
    actorUserId: 7,
    connectionFactory: async () => connection,
    dailyCorrectionGateway: gateway,
  });
  assert.equal(result.ok, true);
  const backfillDelete = connection.calls.find((call) => call.sql.includes('opening_metric_type = ?') && call.sql.includes('stat_date IN'));
  assert.ok(backfillDelete);
  assert.deepEqual(backfillDelete.params, [LEGACY_OPENING_TYPE, '2026-06-01']);
  const insertCall = connection.calls.find((call) => call.sql.startsWith('INSERT INTO fact_opening_account_daily'));
  assert.ok(insertCall);
  assert.deepEqual(insertCall.params, ['2026-06-01', 5, LEGACY_OPENING_TYPE]);
});

test('full import only reads protected organization and channel references', async () => {
  const matrices = validMatrices();
  matrices['01_组织'].push(rowFor('01_组织', {
    department_code: 'root', department_name: '工作簿中的名称不会写库', sort_order: 99, is_enabled: 0,
  }));
  matrices['03_渠道'].push(rowFor('03_渠道', {
    channel_key: 'online', channel_name: '工作簿渠道名不会写库', is_enabled: 0,
  }));
  matrices['04_渠道来源'].push(rowFor('04_渠道来源', {
    source_code: 'wechat', source_name: '工作簿来源名不会写库', channel_key: 'online', is_excluded: 1,
  }));
  matrices['20_公司月回款'].push(rowFor('20_公司月回款', {
    year_month: '2026-06', record_level: 'total', gross_amount_yuan: 1, refund_amount_yuan: 0,
  }));
  const connection = mockConnection({
    protectedMasterRows: {
      departments: [{ department_id: 10, department_code: 'root' }],
      channels: [{ channel_id: 20, channel_key: 'online' }],
      sources: [{ source_id: 30, source_code: 'wechat' }],
    },
  });
  const result = await importAdminDataWorkbook(workbookFromMatrices(matrices), {
    actorUserId: 7,
    connectionFactory: async () => connection,
    dailyCorrectionGateway: mockDailyCorrectionGateway(),
  });
  assert.equal(result.ok, true);
  const protectedWrites = connection.calls.filter((call) => (
    /^(?:INSERT INTO|UPDATE|DELETE FROM)\s+dim_(?:department|channel|channel_source)\b/i.test(call.sql.trim())
  ));
  assert.deepEqual(protectedWrites, []);
  assert.ok(connection.calls.some((call) => call.sql.includes('SELECT department_id, department_code FROM dim_department')));
  assert.ok(connection.calls.some((call) => call.sql.includes('SELECT channel_id, channel_key FROM dim_channel')));
  assert.ok(connection.calls.some((call) => call.sql.includes('SELECT source_id, source_code FROM dim_channel_source')));
});

test('full import rejects unknown protected references before any replacement delete', async () => {
  const matrices = validMatrices();
  matrices['01_组织'].push(rowFor('01_组织', {
    department_code: 'unknown-department', department_name: '未知组织', sort_order: 1, is_enabled: 1,
  }));
  matrices['20_公司月回款'].push(rowFor('20_公司月回款', {
    year_month: '2026-06', record_level: 'total', gross_amount_yuan: 1, refund_amount_yuan: 0,
  }));
  const connection = mockConnection();
  await assert.rejects(importAdminDataWorkbook(workbookFromMatrices(matrices), {
    actorUserId: 7,
    connectionFactory: async () => connection,
    dailyCorrectionGateway: mockDailyCorrectionGateway(),
  }), (error) => error.code === 'PROTECTED_MASTER_REFERENCE_NOT_FOUND'
    && error.statusCode === 409
    && error.details?.missingProtectedReferences?.[0]?.sheet === '01_组织');
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
  assert.equal(connection.state.rolledBack, 1);
});

test('staff-only recovery is writable while protected reference-only workbooks remain empty', async () => {
  const connection = mockConnection();
  const result = await importAdminDataWorkbook(staffOnlyImportWorkbook(), {
    actorUserId: 7,
    connectionFactory: async () => connection,
    dailyCorrectionGateway: mockDailyCorrectionGateway(),
  });
  assert.equal(result.ok, true);
  assert.equal(result.totalRows, 1);
  assert.ok(connection.calls.some((call) => call.sql.includes('INSERT INTO dim_staff')));
  assert.equal(connection.calls.some((call) => (
    /^(?:INSERT INTO|UPDATE|DELETE FROM)\s+dim_(?:department|channel|channel_source)\b/i.test(call.sql.trim())
  )), false);
});

test('staff and product version reconciliation is disclosed and bound to the import token', async () => {
  const managedRowsByTable = {
    dim_staff: [
      {
        staff_id: 1, staff_code: 'staff-old-1', staff_name: '旧人员一', department_id: 10,
        channel_key: null, external_bi_user_id: null, is_sales: 1, is_delivery: 0,
        is_success: 0, is_enabled: 1,
      },
      {
        staff_id: 2, staff_code: 'staff-old-2', staff_name: '旧人员二', department_id: 10,
        channel_key: null, external_bi_user_id: null, is_sales: 1, is_delivery: 0,
        is_success: 0, is_enabled: 1,
      },
    ],
    dim_product_version: [
      {
        version_id: 3, version_key: 'legacy', version_name: '旧版本', standard_price_yuan: '100.00',
        version_type: 'main', sort_order: 1, is_trial: 0, is_enabled: 1,
      },
    ],
  };
  const connection = mockConnection({ managedRowsByTable });
  const workbook = staffOnlyImportWorkbook();
  let confirmationToken = '';
  await assert.rejects(importAdminDataWorkbook(workbook, {
    actorUserId: 7,
    connectionFactory: async () => connection,
    dailyCorrectionGateway: mockDailyCorrectionGateway(),
  }), (error) => {
    confirmationToken = error.details?.replaceDataConfirmationToken || '';
    const impact = error.details?.replaceDataImpact;
    const staffImpact = impact?.managedItems?.find((item) => item.sheet === '02_人员');
    const versionImpact = impact?.managedItems?.find((item) => item.sheet === '05_产品版本');
    return error.code === 'IMPORT_REPLACE_CONFIRMATION_REQUIRED'
      && impact?.managedItems?.length === 2
      && impact?.managedExistingRows === 3
      && impact?.managedIncomingRows === 1
      && impact?.managedDeactivateRows === 3
      && staffImpact?.createRows === 1
      && staffImpact?.deactivateRows === 2
      && versionImpact?.deactivateRows === 1;
  });
  assert.match(confirmationToken, /^[0-9a-f]{64}$/);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);

  managedRowsByTable.dim_staff[0].staff_name = '同数量但内容已变化';
  await assert.rejects(importAdminDataWorkbook(workbook, {
    actorUserId: 7,
    confirmReplaceData: true,
    replaceDataConfirmationToken: confirmationToken,
    connectionFactory: async () => connection,
    dailyCorrectionGateway: mockDailyCorrectionGateway(),
  }), (error) => error.code === 'IMPORT_REPLACE_CONFIRMATION_REQUIRED'
    && error.details?.replaceDataConfirmationToken !== confirmationToken);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
});

test('import replacement confirmation expires when the Beijing reporting month changes', async () => {
  const connection = mockConnection({ tableRowCounts: { fact_revenue_daily: 1 } });
  const workbook = nonEmptyImportWorkbook();
  let julyToken = '';
  await assert.rejects(importAdminDataWorkbook(workbook, {
    actorUserId: 7,
    connectionFactory: async () => connection,
    dailyCorrectionGateway: mockDailyCorrectionGateway(),
    now: Date.parse('2026-07-20T04:00:00.000Z'),
  }), (error) => {
    julyToken = error.details?.replaceDataConfirmationToken || '';
    return error.code === 'IMPORT_REPLACE_CONFIRMATION_REQUIRED'
      && error.details?.replaceDataImpact?.reportingMonth === '2026-07';
  });

  await assert.rejects(importAdminDataWorkbook(workbook, {
    actorUserId: 7,
    confirmReplaceData: true,
    replaceDataConfirmationToken: julyToken,
    connectionFactory: async () => connection,
    dailyCorrectionGateway: mockDailyCorrectionGateway(),
    now: Date.parse('2026-08-20T04:00:00.000Z'),
  }), (error) => error.code === 'IMPORT_REPLACE_CONFIRMATION_REQUIRED'
    && error.details?.replaceDataImpact?.reportingMonth === '2026-08'
    && error.details?.replaceDataConfirmationToken !== julyToken);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
});

test('non-plan facts participate in the state-bound full-import replacement confirmation', async () => {
  const tableRowCounts = { fact_revenue_daily: 7 };
  const connection = mockConnection({ tableRowCounts });
  const workbook = nonEmptyImportWorkbook();
  let staleToken = '';
  await assert.rejects(importAdminDataWorkbook(workbook, {
    actorUserId: 7,
    connectionFactory: async () => connection,
    dailyCorrectionGateway: mockDailyCorrectionGateway(),
  }), (error) => {
    staleToken = error.details?.replaceDataConfirmationToken || '';
    const dailyImpact = error.details?.replaceDataImpact?.items?.find((item) => item.sheet === '22_回款日报');
    return error.code === 'IMPORT_REPLACE_CONFIRMATION_REQUIRED'
      && error.details?.replaceDataImpact?.items?.length === 15
      && error.details?.replaceDataImpact?.existingRows === 7
      && dailyImpact?.existingRows === 7
      && dailyImpact?.incomingRows === 0;
  });
  assert.match(staleToken, /^[0-9a-f]{64}$/);
  const openingCount = connection.calls.find((call) => call.sql.startsWith('SELECT COUNT(*) AS row_count FROM fact_opening_account_daily'));
  assert.match(openingCount.sql, /opening_metric_type NOT IN \(\?, \?, \?, \?\)/);
  assert.deepEqual(openingCount.params, [...EXTERNAL_OPENING_METRIC_TYPES]);
  const orderCount = connection.calls.find((call) => call.sql.startsWith('SELECT COUNT(*) AS row_count FROM fact_revenue_order'));
  assert.match(orderCount.sql, /source_sheet IS NULL OR source_sheet <> \?/);

  tableRowCounts.fact_revenue_daily = 8;
  await assert.rejects(importAdminDataWorkbook(workbook, {
    actorUserId: 7,
    confirmReplaceData: true,
    replaceDataConfirmationToken: staleToken,
    connectionFactory: async () => connection,
    dailyCorrectionGateway: mockDailyCorrectionGateway(),
  }), (error) => error.code === 'IMPORT_REPLACE_CONFIRMATION_REQUIRED'
    && error.details?.replaceDataImpact?.existingRows === 8
    && error.details?.replaceDataConfirmationToken !== staleToken);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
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

test('empty replace sheets require an independent state-bound confirmation before daily-correction confirmation', async () => {
  const connection = mockConnection({
    planRowsByTable: {
      biz_target_monthly: [
        { target_id: 1, year_month: '2026-07', department_id: 10, target_amount_yuan: '100.00', target_opening_count: 1, target_order_count: 2 },
        { target_id: 2, year_month: '2026-08', department_id: 10, target_amount_yuan: '200.00', target_opening_count: 2, target_order_count: 3 },
      ],
      biz_channel_cost_monthly: [
        { cost_id: 3, year_month: '2026-09', channel_id: 20, operations_amount_yuan: '30.00', labor_amount_yuan: null, refund_amount_yuan: null },
      ],
      biz_labor_cost_monthly: [
        { labor_cost_id: 4, year_month: '2026-06', cost_type: 'sales', department_id: null, amount_yuan: '40.00' },
      ],
    },
  });
  const gateway = mockDailyCorrectionGateway({
    impact: {
      batchCount: 1,
      changeCount: 2,
      dates: ['2026-07-19'],
      datasets: ['revenue_daily'],
      confirmationToken: 'd'.repeat(64),
    },
  });
  const workbook = nonEmptyImportWorkbook();
  let replaceDataConfirmationToken = '';
  await assert.rejects(
    importAdminDataWorkbook(workbook, {
      actorUserId: 7,
      connectionFactory: async () => connection,
      dailyCorrectionGateway: gateway,
      now: Date.parse('2026-07-20T04:00:00.000Z'),
    }),
    (error) => {
      replaceDataConfirmationToken = error.details?.replaceDataConfirmationToken || '';
      return error.code === 'IMPORT_REPLACE_CONFIRMATION_REQUIRED'
        && error.statusCode === 409
        && error.details?.requiresReplaceDataConfirmation === true
        && error.details?.replaceDataImpact?.existingRows === 4
        && error.details?.replaceDataImpact?.futureRows === 2
        && error.details?.replaceDataImpact?.incomingRows === 1
        && error.details?.replaceDataImpact?.incomingFutureRows === 0
        && error.details?.replaceDataImpact?.items?.length === 15;
    },
  );
  assert.match(replaceDataConfirmationToken, /^[0-9a-f]{64}$/);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
  assert.deepEqual(gateway.calls, []);

  let overwriteConfirmationToken = '';
  await assert.rejects(
    importAdminDataWorkbook(workbook, {
      actorUserId: 7,
      confirmReplaceData: true,
      replaceDataConfirmationToken,
      connectionFactory: async () => connection,
      dailyCorrectionGateway: gateway,
      now: Date.parse('2026-07-20T04:00:00.000Z'),
    }),
    (error) => {
      overwriteConfirmationToken = error.details?.overwriteConfirmationToken || '';
      return error.code === 'DAILY_CORRECTIONS_OVERWRITE_CONFIRMATION_REQUIRED';
    },
  );
  assert.match(overwriteConfirmationToken, /^[0-9a-f]{64}$/);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);

  const result = await importAdminDataWorkbook(workbook, {
    actorUserId: 7,
    confirmReplaceData: true,
    replaceDataConfirmationToken,
    confirmOverwriteCorrections: true,
    overwriteConfirmationToken,
    connectionFactory: async () => connection,
    dailyCorrectionGateway: gateway,
    now: Date.parse('2026-07-20T04:00:00.000Z'),
  });
  assert.equal(result.ok, true);
  assert.equal(result.replaceDataImpact.existingRows, 4);
  assert.equal(result.replaceDataImpact.futureRows, 2);
  assert.equal(result.replaceDataConfirmed, true);
  assert.equal(result.correctionOverwriteConfirmed, true);
  assert.deepEqual(gateway.calls.map((call) => call.method), [
    'getPendingCorrectionImpact',
    'getPendingCorrectionImpact',
    'supersedeCorrectionsForDatasets',
  ]);
});

test('non-empty partial plan sheets still require confirmation before replacing all stored data', async () => {
  const connection = mockConnection({
    planRowsByTable: {
      biz_target_monthly: [
        { target_id: 1, year_month: '2026-07', department_id: 10, target_amount_yuan: '100.00', target_opening_count: 1, target_order_count: 2 },
        { target_id: 2, year_month: '2026-08', department_id: 10, target_amount_yuan: '200.00', target_opening_count: 2, target_order_count: 3 },
        { target_id: 3, year_month: '2026-09', department_id: 10, target_amount_yuan: '300.00', target_opening_count: 3, target_order_count: 4 },
      ],
      biz_channel_cost_monthly: [
        { cost_id: 4, year_month: '2026-09', channel_id: 20, operations_amount_yuan: '30.00', labor_amount_yuan: null, refund_amount_yuan: null },
      ],
      biz_labor_cost_monthly: [
        { labor_cost_id: 5, year_month: '2026-06', cost_type: 'sales', department_id: null, amount_yuan: '40.00' },
      ],
    },
  });
  const workbook = partialPlanImportWorkbook();
  const gateway = mockDailyCorrectionGateway();
  let confirmationToken = '';
  await assert.rejects(
    importAdminDataWorkbook(workbook, {
      actorUserId: 7,
      connectionFactory: async () => connection,
      dailyCorrectionGateway: gateway,
      now: Date.parse('2026-07-20T04:00:00.000Z'),
    }),
    (error) => {
      confirmationToken = error.details?.replaceDataConfirmationToken || '';
      const targetImpact = error.details?.replaceDataImpact?.items?.find((item) => item.key === 'organizationTargets');
      return error.code === 'IMPORT_REPLACE_CONFIRMATION_REQUIRED'
        && error.details?.replaceDataImpact?.existingRows === 5
        && error.details?.replaceDataImpact?.futureRows === 3
        && error.details?.replaceDataImpact?.incomingRows === 3
        && error.details?.replaceDataImpact?.incomingFutureRows === 3
        && targetImpact?.existingRows === 3
        && targetImpact?.incomingRows === 1;
    },
  );
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
  const result = await importAdminDataWorkbook(workbook, {
    actorUserId: 7,
    confirmReplaceData: true,
    replaceDataConfirmationToken: confirmationToken,
    connectionFactory: async () => connection,
    dailyCorrectionGateway: gateway,
    now: Date.parse('2026-07-20T04:00:00.000Z'),
  });
  assert.equal(result.ok, true);
  assert.equal(result.replaceDataConfirmed, true);
  assert.equal(result.replaceDataImpact.incomingRows, 3);
  assert.equal(connection.calls.some((call) => call.sql === 'DELETE FROM biz_target_monthly'), true);
});

test('import replace confirmation token expires when a same-sized plan changes', async () => {
  const targetRows = [
    { target_id: 1, year_month: '2026-08', department_id: 10, target_amount_yuan: '100.00', target_opening_count: 1, target_order_count: 2 },
  ];
  const connection = mockConnection({ planRowsByTable: { biz_target_monthly: targetRows } });
  const workbook = partialPlanImportWorkbook();
  let staleToken = '';
  await assert.rejects(
    importAdminDataWorkbook(workbook, {
      actorUserId: 7,
      connectionFactory: async () => connection,
      dailyCorrectionGateway: mockDailyCorrectionGateway(),
      now: Date.parse('2026-07-20T04:00:00.000Z'),
    }),
    (error) => {
      staleToken = error.details?.replaceDataConfirmationToken || '';
      return error.code === 'IMPORT_REPLACE_CONFIRMATION_REQUIRED';
    },
  );
  targetRows[0] = { ...targetRows[0], target_amount_yuan: '101.00' };
  await assert.rejects(
    importAdminDataWorkbook(workbook, {
      actorUserId: 7,
      confirmReplaceData: true,
      replaceDataConfirmationToken: staleToken,
      connectionFactory: async () => connection,
      dailyCorrectionGateway: mockDailyCorrectionGateway(),
      now: Date.parse('2026-07-20T04:00:00.000Z'),
    }),
    (error) => error.code === 'IMPORT_REPLACE_CONFIRMATION_REQUIRED'
      && error.details?.replaceDataImpact?.existingRows === 1
      && error.details?.replaceDataConfirmationToken !== staleToken,
  );
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
});

test('import replace confirmation token is bound to the actor and workbook hash', async () => {
  const connection = mockConnection({
    planRowsByTable: {
      biz_target_monthly: [
        { target_id: 1, year_month: '2026-08', department_id: 10, target_amount_yuan: '100.00', target_opening_count: 1, target_order_count: 2 },
      ],
    },
  });
  const workbook = nonEmptyImportWorkbook();
  let originalToken = '';
  await assert.rejects(
    importAdminDataWorkbook(workbook, {
      actorUserId: 7,
      connectionFactory: async () => connection,
      dailyCorrectionGateway: mockDailyCorrectionGateway(),
    }),
    (error) => {
      originalToken = error.details?.replaceDataConfirmationToken || '';
      return error.code === 'IMPORT_REPLACE_CONFIRMATION_REQUIRED';
    },
  );
  let actorToken = '';
  await assert.rejects(
    importAdminDataWorkbook(workbook, {
      actorUserId: 8,
      confirmReplaceData: true,
      replaceDataConfirmationToken: originalToken,
      connectionFactory: async () => connection,
      dailyCorrectionGateway: mockDailyCorrectionGateway(),
    }),
    (error) => {
      actorToken = error.details?.replaceDataConfirmationToken || '';
      return error.code === 'IMPORT_REPLACE_CONFIRMATION_REQUIRED';
    },
  );
  assert.notEqual(actorToken, originalToken);

  let workbookToken = '';
  await assert.rejects(
    importAdminDataWorkbook(nonEmptyImportWorkbook(2), {
      actorUserId: 7,
      confirmReplaceData: true,
      replaceDataConfirmationToken: originalToken,
      connectionFactory: async () => connection,
      dailyCorrectionGateway: mockDailyCorrectionGateway(),
    }),
    (error) => {
      workbookToken = error.details?.replaceDataConfirmationToken || '';
      return error.code === 'IMPORT_REPLACE_CONFIRMATION_REQUIRED';
    },
  );
  assert.notEqual(workbookToken, originalToken);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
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

test('bulk import preserves the business error and logs a failed audit write', async () => {
  const businessError = new Error('forced write failure');
  const auditError = new Error('forced audit failure');
  auditError.sqlMessage = 'PASSWORD_SENTINEL WORKBOOK_SENTINEL METADATA_SENTINEL';
  auditError.workbookPayload = 'WORKBOOK_SENTINEL';
  const connection = mockConnection({
    failOn: 'DELETE FROM fact_revenue_order',
    failAudit: true,
    businessError,
    auditError,
  });
  const matrices = validMatrices();
  matrices['21_自营订单'].push(rowFor('21_自营订单', {
    stat_date: '2026-07-01', order_no: 'ORDER-1',
    sales_amount_yuan: 100, price_amount_yuan: 100, refund_amount_yuan: 0, order_type: 'new',
  }));
  const originalConsoleError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args);
  try {
    await assert.rejects(
      importAdminDataWorkbook(workbookFromMatrices(matrices), {
        actorUserId: 7,
        connectionFactory: async () => connection,
        dailyCorrectionGateway: mockDailyCorrectionGateway(),
      }),
      (error) => error === businessError,
    );
  } finally {
    console.error = originalConsoleError;
  }
  assert.equal(connection.state.began, 1);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 1);
  assert.equal(logged.length, 1);
  assert.match(String(logged[0][0]), /admin-audit/);
  assert.deepEqual(logged[0][1].actionType, 'bulk_import');
  assert.deepEqual(logged[0][1].status, 'failed');
  assert.ok(logged[0][1].error instanceof Error);
  assert.match(logged[0][1].error.message, /forced audit failure/);
  assert.doesNotMatch(
    inspect(logged[0][1].error, { showHidden: true }),
    /PASSWORD_SENTINEL|WORKBOOK_SENTINEL|METADATA_SENTINEL/,
  );
});

test('scoped clear validates scope, verifies password, holds one lock and audits actual rows', async () => {
  const connection = mockConnection({ existingTables: [] });
  const dailyCorrectionGateway = mockDailyCorrectionGateway();
  let receivedScope = null;
  let verifiedInput = null;
  const scopePreviewer = async (_connection, scope) => ({
    scope: { startDate: scope.startDate, endDate: scope.endDate, groupKeys: scope.groupKeys },
    months: ['2026-07'],
    groups: [{ key: 'revenue', rows: 12 }],
    cleared: [{ groupKey: 'revenue', table: 'fact_revenue_daily', rows: 12 }],
    totalRows: 12,
  });
  const preview = await previewAdminDataClear({
    actorUserId: 9,
    startDate: '2026-07-01',
    endDate: '2026-07-15',
    groupKeys: ['revenue'],
    connectionFactory: async () => connection,
    scopePreviewer,
  });
  const result = await clearAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: CLEAR_CONFIRMATION_TEXT,
    startDate: '2026-07-01',
    endDate: '2026-07-15',
    groupKeys: ['revenue'],
    previewToken: preview.previewToken,
    connectionFactory: async () => connection,
    passwordVerifier: async (password, stored) => {
      verifiedInput = { password, stored };
      return true;
    },
    dailyCorrectionGateway,
    scopePreviewer,
    scopeDeleter: async (_connection, scope) => {
      assert.deepEqual(verifiedInput, { password: 'Secret-123', stored: 'stored' });
      receivedScope = scope;
      return {
        scope: { startDate: scope.startDate, endDate: scope.endDate, groupKeys: scope.groupKeys },
        months: ['2026-07'],
        groups: [{ key: 'revenue', rows: 12 }],
        cleared: [{ groupKey: 'revenue', table: 'fact_revenue_daily', rows: 12 }],
        totalRows: 12,
      };
    },
  });
  assert.equal(receivedScope.endExclusive, '2026-07-16');
  assert.deepEqual(verifiedInput, { password: 'Secret-123', stored: 'stored' });
  assert.equal(result.ok, true);
  assert.equal(result.totalRows, 12);
  assert.equal(connection.state.began, 1);
  assert.equal(connection.state.committed, 1);
  assert.equal(connection.state.rolledBack, 0);
  assert.equal(JSON.stringify(connection.calls).includes('Secret-123'), false);
  assert.equal(connection.calls.some((call) => /\b(TRUNCATE|CREATE|ALTER|DROP)\b/i.test(call.sql)), false);
  assert.equal(dailyCorrectionGateway.calls.length, 1);
  assert.deepEqual(dailyCorrectionGateway.calls[0], {
    method: 'supersedeCorrectionsForDatasets',
    options: {
      datasets: ['revenue_daily', 'revenue_order'],
      coverageByDataset: {
        revenue_daily: { dateRanges: [{ startDate: '2026-07-01', endExclusive: '2026-07-16' }] },
        revenue_order: { dateRanges: [{ startDate: '2026-07-01', endExclusive: '2026-07-16' }] },
      },
      source: 'admin_range_clear',
      actorUserId: 9,
      auditId: 99,
    },
  });
  assert.equal(connection.calls.filter((call) => call.sql.includes('GET_LOCK')).length, 1);
  assert.equal(connection.calls.filter((call) => call.sql.includes('RELEASE_LOCK')).length, 1);
  const audit = connection.calls.find((call) => call.sql.includes('INSERT INTO admin_audit_log'));
  const metadata = JSON.parse(audit.params[5]);
  assert.equal(metadata.confirmationMatched, true);
  assert.equal(metadata.totalRows, 12);
  const auditIndex = connection.calls.findIndex((call) => call.sql.includes('admin_audit_log'));
  const supersedeIndex = connection.calls.findIndex((call) => call.sql === 'DAILY_CORRECTION_SUPERSEDE');
  const commitIndex = connection.calls.findIndex((call) => call.sql === 'COMMIT');
  assert.ok(auditIndex < supersedeIndex && supersedeIndex < commitIndex);
});

test('scoped clear rolls back the range delete when daily correction invalidation fails', async () => {
  const connection = mockConnection();
  let deleted = false;
  const scopePreviewer = async (_connection, scope) => ({
    scope: { startDate: scope.startDate, endDate: scope.endDate, groupKeys: scope.groupKeys },
    months: ['2026-07'],
    groups: [{ key: 'revenue', rows: 1 }],
    cleared: [{ groupKey: 'revenue', table: 'fact_revenue_daily', rows: 1 }],
    totalRows: 1,
  });
  const preview = await previewAdminDataClear({
    actorUserId: 9,
    startDate: '2026-07-01', endDate: '2026-07-15', groupKeys: ['revenue'],
    connectionFactory: async () => connection,
    scopePreviewer,
  });
  await assert.rejects(clearAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: CLEAR_CONFIRMATION_TEXT,
    startDate: '2026-07-01',
    endDate: '2026-07-15',
    groupKeys: ['revenue'],
    previewToken: preview.previewToken,
    connectionFactory: async () => connection,
    passwordVerifier: async () => true,
    dailyCorrectionGateway: mockDailyCorrectionGateway({ failSupersede: true }),
    scopePreviewer,
    scopeDeleter: async () => {
      deleted = true;
      return {
        scope: { startDate: '2026-07-01', endDate: '2026-07-15', groupKeys: ['revenue'] },
        months: ['2026-07'],
        groups: [{ key: 'revenue', rows: 1 }],
        cleared: [{ groupKey: 'revenue', table: 'fact_revenue_daily', rows: 1 }],
        totalRows: 1,
      };
    },
  }), /forced correction supersession failure/);
  assert.equal(deleted, true);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 1);
});

test('missing scope never falls back to whole-table delete', async () => {
  let opened = false;
  await assert.rejects(clearAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: '清除所选业务数据',
    connectionFactory: async () => {
      opened = true;
      return mockConnection();
    },
  }), (error) => error.statusCode === 400);
  assert.equal(opened, false);
});

test('invalid scope returns 400 before opening a database connection', async () => {
  let opened = false;
  await assert.rejects(clearAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: '清除所选业务数据',
    startDate: '2026-07-15',
    endDate: '2026-07-01',
    groupKeys: ['revenue'],
    connectionFactory: async () => {
      opened = true;
      return mockConnection();
    },
  }), (error) => error.statusCode === 400 && error.code === 'REVERSED_CLEAR_RANGE');
  assert.equal(opened, false);
});

test('clear requires the fixed confirmation phrase before opening a database connection', async () => {
  let opened = false;
  await assert.rejects(clearAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: '清除业务数据',
    startDate: '2026-07-01',
    endDate: '2026-07-15',
    groupKeys: ['revenue'],
    connectionFactory: async () => {
      opened = true;
      return mockConnection();
    },
  }), (error) => error.statusCode === 400 && error.code === 'CLEAR_CONFIRMATION_MISMATCH');
  assert.equal(CLEAR_CONFIRMATION_TEXT, '清除所选业务数据');
  assert.equal(opened, false);
});

test('preview is read-only and returns the shared scope summary', async () => {
  const connection = mockConnection();
  const result = await previewAdminDataClear({
    actorUserId: 9,
    startDate: '2026-07-01',
    endDate: '2026-07-15',
    groupKeys: ['cost'],
    connectionFactory: async () => connection,
    scopePreviewer: async (_connection, scope) => ({
      scope: { startDate: scope.startDate, endDate: scope.endDate, groupKeys: scope.groupKeys },
      months: scope.months,
      groups: [{ key: 'cost', rows: 3 }],
      cleared: [],
      totalRows: 3,
    }),
  });
  assert.equal(result.totalRows, 3);
  assert.match(result.previewToken, /^[0-9a-f]{64}$/);
  assert.equal(connection.state.began, 0);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 0);
  assert.equal(connection.state.ended, 1);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
  assert.equal(connection.calls.some((call) => call.sql.includes('admin_audit_log')), false);
});

test('scoped clear rejects a stale or cross-actor preview before deletion', async () => {
  const connection = mockConnection();
  let rows = 2;
  let deleted = false;
  const scopePreviewer = async (_connection, scope) => ({
    scope: { startDate: scope.startDate, endDate: scope.endDate, groupKeys: scope.groupKeys },
    months: scope.months,
    groups: [{ key: 'cost', rows }],
    cleared: [{ groupKey: 'cost', table: 'biz_channel_cost_monthly', rows }],
    totalRows: rows,
  });
  const preview = await previewAdminDataClear({
    actorUserId: 9,
    startDate: '2026-07-01', endDate: '2026-07-15', groupKeys: ['cost'],
    connectionFactory: async () => connection,
    scopePreviewer,
  });
  rows = 3;
  await assert.rejects(clearAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: CLEAR_CONFIRMATION_TEXT,
    previewToken: preview.previewToken,
    startDate: '2026-07-01', endDate: '2026-07-15', groupKeys: ['cost'],
    connectionFactory: async () => connection,
    passwordVerifier: async () => true,
    scopePreviewer,
    scopeDeleter: async () => { deleted = true; },
  }), (error) => error.code === 'CLEAR_PREVIEW_STALE'
    && error.statusCode === 409
    && error.details?.clearPreview?.totalRows === 3);
  assert.equal(deleted, false);
  assert.equal(connection.state.rolledBack, 1);

  const currentActorPreview = await previewAdminDataClear({
    actorUserId: 9,
    startDate: '2026-07-01', endDate: '2026-07-15', groupKeys: ['cost'],
    connectionFactory: async () => connection,
    scopePreviewer,
  });
  const otherActorPreview = await previewAdminDataClear({
    actorUserId: 8,
    startDate: '2026-07-01', endDate: '2026-07-15', groupKeys: ['cost'],
    connectionFactory: async () => connection,
    scopePreviewer,
  });
  assert.notEqual(otherActorPreview.previewToken, currentActorPreview.previewToken);
});

test('preview always closes its connection when the shared preview engine fails', async () => {
  const connection = mockConnection();
  await assert.rejects(previewAdminDataClear({
    startDate: '2026-07-01',
    endDate: '2026-07-15',
    groupKeys: ['cost'],
    connectionFactory: async () => connection,
    scopePreviewer: async () => {
      throw new Error('forced preview failure');
    },
  }), /forced preview failure/);
  assert.equal(connection.state.ended, 1);
  assert.equal(connection.state.began, 0);
});

test('clear preview and delete handlers reject non-super-admin users even if permission data is misconfigured', async () => {
  for (const handler of [
    handleAdminDataClearPreviewRequest,
    handleAdminDataClearRequest,
    handleAdminDataClearAllPreviewRequest,
    handleAdminDataClearAllRequest,
  ]) {
    const request = new EventEmitter();
    request.headers = {};
    request.user = { role: 'admin', permissions: { canClearData: true } };
    const response = mockJsonResponse();
    const pending = handler(request, response);
    request.emit('end');
    await pending;
    assert.equal(response.statusCode, 403);
    assert.equal(response.payload.code, 'FORBIDDEN');
  }
});

test('clear transaction rejects a non-super-admin before password verification or scoped deletion', async () => {
  const connection = mockConnection({
    actor: {
      password_hash: 'stored',
      is_enabled: 1,
      must_change_password: 0,
      role_key: 'admin',
      can_bulk_import: 1,
      can_clear_data: 1,
    },
  });
  let passwordVerified = false;
  let deleted = false;
  await assert.rejects(clearAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: '清除所选业务数据',
    startDate: '2026-07-01',
    endDate: '2026-07-15',
    groupKeys: ['revenue'],
    connectionFactory: async () => connection,
    passwordVerifier: async () => {
      passwordVerified = true;
      return true;
    },
    scopeDeleter: async () => {
      deleted = true;
      return { months: [], groups: [], cleared: [], totalRows: 0 };
    },
  }), (error) => error.code === 'ADMIN_PERMISSION_REVOKED' && error.statusCode === 403);
  assert.equal(passwordVerified, false);
  assert.equal(deleted, false);
  assert.equal(connection.state.began, 1);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 1);
});

test('scoped clear revalidates the current password before calling the delete engine', async () => {
  const connection = mockConnection();
  let deleted = false;
  await assert.rejects(clearAdminData({
    actorUserId: 9,
    password: 'Wrong-123',
    confirmation: '清除所选业务数据',
    startDate: '2026-07-01',
    endDate: '2026-07-15',
    groupKeys: ['revenue'],
    connectionFactory: async () => connection,
    passwordVerifier: async () => false,
    scopeDeleter: async () => {
      deleted = true;
      return { months: [], groups: [], cleared: [], totalRows: 0 };
    },
  }), (error) => error.code === 'INVALID_CURRENT_PASSWORD' && error.statusCode === 400);
  assert.equal(deleted, false);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 1);
  assert.equal(JSON.stringify(connection.calls).includes('Wrong-123'), false);
});

test('scoped clear rolls back and audits normalized scope when deletion fails', async () => {
  const connection = mockConnection();
  const scopePreviewer = async (_connection, scope) => ({
    scope: { startDate: scope.startDate, endDate: scope.endDate, groupKeys: scope.groupKeys },
    months: ['2026-07'],
    groups: [{ key: 'revenue', rows: 1 }],
    cleared: [{ groupKey: 'revenue', table: 'fact_revenue_daily', rows: 1 }],
    totalRows: 1,
  });
  const preview = await previewAdminDataClear({
    actorUserId: 9,
    startDate: '2026-07-01', endDate: '2026-07-15', groupKeys: ['revenue'],
    connectionFactory: async () => connection,
    scopePreviewer,
  });
  await assert.rejects(clearAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: '清除所选业务数据',
    startDate: '2026-07-01',
    endDate: '2026-07-15',
    groupKeys: ['revenue'],
    previewToken: preview.previewToken,
    connectionFactory: async () => connection,
    passwordVerifier: async () => true,
    scopePreviewer,
    scopeDeleter: async () => {
      throw new Error('forced scoped delete failure');
    },
  }), /forced scoped delete failure/);
  assert.equal(connection.state.began, 1);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 1);
  const audits = connection.calls.filter((call) => call.sql.includes('INSERT INTO admin_audit_log'));
  assert.equal(audits.length, 1);
  assert.equal(audits[0].params[2], 'failed');
  assert.deepEqual(JSON.parse(audits[0].params[5]).scope, {
    startDate: '2026-07-01',
    endDate: '2026-07-15',
    groupKeys: ['revenue'],
  });
  assert.equal(JSON.stringify(connection.calls).includes('Secret-123'), false);
});

test('registers scoped clear preview behind the clear-data guard in production and Vite', () => {
  const serverSource = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const viteSource = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
  // requireAdminDataClearPage = requirePageAccess('admin-data', requireClearDataAccess)
  assert.match(
    serverSource,
    /requireAdminDataClearPage = requirePageAccess\('admin-data', requireClearDataAccess\)/,
  );
  assert.match(
    serverSource,
    /\/api\/admin\/data\/clear\/preview'[\s\S]*?requireAdminDataClearPage\(handleAdminDataClearPreviewRequest\)/,
  );
  assert.match(
    viteSource,
    /requireAdminDataClearPage = requirePageAccess\('admin-data', requireClearDataAccess\)/,
  );
  assert.match(
    viteSource,
    /\/api\/admin\/data\/clear\/preview'[\s\S]*?handler = handleAdminDataClearPreviewRequest[\s\S]*?guard = requireAdminDataClearPage/,
  );
});

test('permanent clear preview reports its explicit impact, future plans, preserved data, and state token', async () => {
  const connection = mockConnection({
    existingTables: [
      'fact_opening_account_daily',
      'fact_revenue_daily',
      'biz_delivery_target_monthly',
      'biz_target_monthly',
      'biz_channel_cost_monthly',
      'biz_labor_cost_monthly',
    ],
    tableRowCounts: {
      fact_opening_account_daily: 8,
      fact_revenue_daily: 21,
      biz_delivery_target_monthly: 7,
      biz_target_monthly: 12,
      biz_channel_cost_monthly: 6,
      biz_labor_cost_monthly: 4,
    },
    futureRowCounts: {
      biz_delivery_target_monthly: 3,
      biz_target_monthly: 5,
      biz_channel_cost_monthly: 2,
      biz_labor_cost_monthly: 1,
    },
  });
  const dailyCorrectionGateway = mockDailyCorrectionGateway({
    impact: {
      batchCount: 2,
      changeCount: 9,
      dates: ['2026-07-18'],
      datasets: ['revenue_daily', 'delivery_order'],
      confirmationToken: 'a'.repeat(64),
    },
  });

  const result = await previewClearAllAdminData({
    actorUserId: 9,
    connectionFactory: async () => connection,
    dailyCorrectionGateway,
    now: Date.parse('2026-07-20T04:00:00.000Z'),
  });

  assert.equal(result.ok, true);
  assert.equal(result.reportingMonth, '2026-07');
  assert.equal(result.totalRows, 58);
  assert.equal(result.tableCounts.length, 17);
  assert.equal(result.tableCounts.find((item) => item.table === 'fact_revenue_daily')?.rows, 21);
  assert.equal(result.tableCounts.find((item) => item.table === 'fact_customer_refund')?.rows, 0);
  assert.equal(result.futurePlans.totalRows, 11);
  assert.deepEqual(result.futurePlans.items.map((item) => [item.key, item.rows]), [
    ['organizationTargets', 5],
    ['deliveryTargets', 3],
    ['channelCosts', 2],
    ['laborCosts', 1],
  ]);
  assert.equal(result.dailyCorrections.batchCount, 2);
  assert.equal(result.dailyCorrections.changeCount, 9);
  assert.ok(result.preservedItems.some((item) => /外部积分/.test(item.label)));
  assert.ok(result.preservedItems.some((item) => /账号/.test(item.label)));
  assert.equal(result.preservedTableNames.includes('biz_compute_target_monthly'), false);
  assert.ok(result.preservedTableNames.includes('dim_department'));
  assert.ok(result.preservedTableNames.includes('admin_audit_log'));
  assert.match(result.previewToken, /^[0-9a-f]{64}$/);
  const openingCount = connection.calls.find((call) => /COUNT\(\*\).*fact_opening_account_daily/.test(call.sql));
  assert.match(openingCount.sql, /opening_metric_type NOT IN \(\?, \?, \?, \?\)/);
  assert.deepEqual(openingCount.params, [...EXTERNAL_OPENING_METRIC_TYPES]);
  assert.deepEqual(dailyCorrectionGateway.calls[0].options.datasets, ADMIN_DATA_IMPORT_DAILY_DATASETS);
});

test('permanent clear deletes only the whitelist and invalidates all daily corrections atomically', async () => {
  const existingTables = [
    'fact_presale_trial_extension',
    'fact_presale_trial',
    'fact_compute_usage_daily',
    'fact_opening_account_daily',
    'fact_revenue_daily',
    'dim_staff',
    'dim_department',
    'dim_user',
    'admin_audit_log',
    'customer_private_table',
  ];
  const previewConnection = mockConnection({ existingTables });
  const connection = mockConnection({ existingTables });
  const dailyCorrectionGateway = mockDailyCorrectionGateway();
  const preview = await previewClearAllAdminData({
    actorUserId: 9,
    connectionFactory: async () => previewConnection,
    dailyCorrectionGateway,
  });
  let verifiedInput = null;

  const result = await clearAllAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: CLEAR_ALL_CONFIRMATION_TEXT,
    previewToken: preview.previewToken,
    connectionFactory: async () => connection,
    passwordVerifier: async (password, stored) => {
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
  const deletes = connection.calls.filter((call) => call.sql.startsWith('DELETE FROM'));
  assert.deepEqual(deletes.map((call) => call.sql.match(/^DELETE FROM ([a-zA-Z0-9_]+)/)?.[1]), [
    'fact_presale_trial_extension',
    'fact_presale_trial',
    'fact_opening_account_daily',
    'fact_revenue_daily',
  ]);
  assert.equal(deletes.some((call) => call.sql.includes('fact_compute_usage_daily')), false);
  assert.equal(deletes.some((call) => call.sql.includes('dim_staff')), false);
  assert.equal(deletes.some((call) => call.sql.includes('admin_audit_log')), false);
  assert.equal(deletes.some((call) => call.sql.includes('customer_private_table')), false);
  const openingDelete = deletes.find((call) => call.sql.includes('fact_opening_account_daily'));
  assert.match(openingDelete.sql, /opening_metric_type NOT IN \(\?, \?, \?, \?\)/);
  assert.deepEqual(openingDelete.params, [...EXTERNAL_OPENING_METRIC_TYPES]);
  assert.equal(JSON.stringify(connection.calls).includes('Secret-123'), false);
  assert.equal(connection.calls.some((call) => /\b(TRUNCATE|CREATE|ALTER|DROP)\b/i.test(call.sql)), false);
  const successAudit = connection.calls.find((call) => (
    call.sql.includes('INSERT INTO admin_audit_log') && call.params[2] === 'success'
  ));
  assert.equal(successAudit.params[1], 'clear_all_business_data');
  const supersession = dailyCorrectionGateway.calls.at(-1);
  assert.equal(supersession.method, 'supersedeCorrectionsForDatasets');
  assert.deepEqual(supersession.options.datasets, ADMIN_DATA_IMPORT_DAILY_DATASETS);
  assert.equal(supersession.options.source, 'admin_clear_all');
  assert.equal(supersession.options.actorUserId, 9);
  assert.equal(supersession.options.auditId, 99);
});

test('permanent clear rejects a stale preview token before deleting any table', async () => {
  const previewConnection = mockConnection({
    existingTables: ['fact_revenue_daily'],
    tableRowCounts: { fact_revenue_daily: 4 },
  });
  const connection = mockConnection({
    existingTables: ['fact_revenue_daily'],
    tableRowCounts: { fact_revenue_daily: 5 },
  });
  const dailyCorrectionGateway = mockDailyCorrectionGateway();
  const preview = await previewClearAllAdminData({
    actorUserId: 9,
    connectionFactory: async () => previewConnection,
    dailyCorrectionGateway,
  });

  await assert.rejects(clearAllAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: CLEAR_ALL_CONFIRMATION_TEXT,
    previewToken: preview.previewToken,
    connectionFactory: async () => connection,
    passwordVerifier: async () => true,
    dailyCorrectionGateway,
  }), (error) => error.code === 'CLEAR_ALL_PREVIEW_STALE' && error.statusCode === 409);
  assert.equal(connection.state.began, 1);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 1);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
});

test('permanent clear preview token is bound to the super-admin actor', async () => {
  const previewConnection = mockConnection({
    existingTables: ['fact_revenue_daily'],
    tableRowCounts: { fact_revenue_daily: 4 },
  });
  const connection = mockConnection({
    existingTables: ['fact_revenue_daily'],
    tableRowCounts: { fact_revenue_daily: 4 },
  });
  const dailyCorrectionGateway = mockDailyCorrectionGateway();
  const preview = await previewClearAllAdminData({
    actorUserId: 9,
    connectionFactory: async () => previewConnection,
    dailyCorrectionGateway,
  });

  await assert.rejects(clearAllAdminData({
    actorUserId: 10,
    password: 'Secret-123',
    confirmation: CLEAR_ALL_CONFIRMATION_TEXT,
    previewToken: preview.previewToken,
    connectionFactory: async () => connection,
    passwordVerifier: async () => true,
    dailyCorrectionGateway,
  }), (error) => error.code === 'CLEAR_ALL_PREVIEW_STALE' && error.statusCode === 409);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM')), false);
});

test('permanent clear rolls back all deletes when daily correction invalidation fails', async () => {
  const previewConnection = mockConnection({ existingTables: ['fact_revenue_daily'] });
  const connection = mockConnection({ existingTables: ['fact_revenue_daily'] });
  const dailyCorrectionGateway = mockDailyCorrectionGateway({ failSupersede: true });
  const preview = await previewClearAllAdminData({
    actorUserId: 9,
    connectionFactory: async () => previewConnection,
    dailyCorrectionGateway,
  });

  await assert.rejects(clearAllAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: CLEAR_ALL_CONFIRMATION_TEXT,
    previewToken: preview.previewToken,
    connectionFactory: async () => connection,
    passwordVerifier: async () => true,
    dailyCorrectionGateway,
  }), /forced correction supersession failure/);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 1);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM fact_revenue_daily')), true);
  const failureAudit = connection.calls.find((call) => (
    call.sql.includes('INSERT INTO admin_audit_log') && call.params[2] === 'failed'
  ));
  assert.equal(failureAudit.params[1], 'clear_all_business_data');
});

test('permanent clear rolls back earlier deletes when a later allowlisted delete fails', async () => {
  const existingTables = ['fact_revenue_daily', 'biz_target_monthly'];
  const preview = await previewClearAllAdminData({
    actorUserId: 9,
    connectionFactory: async () => mockConnection({ existingTables }),
  });
  const connection = mockConnection({
    existingTables,
    failOn: 'DELETE FROM biz_target_monthly',
  });

  await assert.rejects(clearAllAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: CLEAR_ALL_CONFIRMATION_TEXT,
    previewToken: preview.previewToken,
    connectionFactory: async () => connection,
    passwordVerifier: async () => true,
  }), /forced write failure/);
  assert.equal(connection.state.began, 1);
  assert.equal(connection.state.committed, 0);
  assert.equal(connection.state.rolledBack, 1);
  assert.equal(connection.calls.some((call) => call.sql.startsWith('DELETE FROM fact_revenue_daily')), true);
});

test('permanent clear transaction rechecks super-admin clear privilege before password or enumeration', async () => {
  const connection = mockConnection({
    existingTables: ['fact_revenue_daily'],
    actor: {
      password_hash: 'stored',
      is_enabled: 1,
      must_change_password: 0,
      role_key: 'admin',
      can_bulk_import: 1,
      can_clear_data: 1,
    },
  });
  let passwordVerified = false;

  await assert.rejects(clearAllAdminData({
    actorUserId: 9,
    password: 'Secret-123',
    confirmation: CLEAR_ALL_CONFIRMATION_TEXT,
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

test('permanent clear preview handler is no-store and both endpoints use the strict clear guard', () => {
  const source = readFileSync(new URL('./adminData.js', import.meta.url), 'utf8');
  assert.match(
    source,
    /handleAdminDataClearAllPreviewRequest[\s\S]*?requireClearPermission\(req, res\)[\s\S]*?setHeader\('Cache-Control', 'no-store'\)/,
  );
  assert.match(
    source,
    /handleAdminDataClearAllRequest[\s\S]*?requireClearPermission\(req, res\)/,
  );
});
