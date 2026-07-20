const ZERO_WIDTH_PATTERN = /[\u180e\u200b-\u200d\u2060\ufeff]/gu;
const ALL_WHITESPACE_PATTERN = /\p{White_Space}+/gu;
const ASCII_UPPERCASE_PATTERN = /[A-Z]/g;
const INVALID_CUSTOMER_KEYS = new Set(['#n/a', '#name?', 'n/a', 'null', 'undefined', '-', '--']);

const PAYMENT_HEADERS = Object.freeze([
  '发放日期',
  '企微客户群群名',
  '福客系统负责人',
  '版本',
  '订单号',
  '需计算回款',
  '备注',
  '试用转正式',
  '销售',
  '上级',
  '购买类型',
  '线索来源',
  '匹配试用转正式',
  '新签回款',
  '续费回款',
  '增购回款',
  '试用转正式扣款',
]);

const TRIAL_HEADERS = Object.freeze([
  '姓名',
  '客户名（与后台负责人字段一致）',
  '前配置员是谁',
  '这个客户从几号开始接入你手上的',
  '接入后核心的点',
  '销售',
  '开户日期',
  '试用到期日期',
  '是否过期',
  '是否有延期',
  '是否停止服务',
  '转化概率',
  '升级日期',
  '购买版本',
  '试用付款凭证',
  '付款凭证',
  '付款金额',
  '付款日期',
  '实际转接售中日期（落实到有售中具体人员接手的日期，进群）',
  '是否已经转接售中',
  '是否需要驻场（日期）',
  '初始化配置',
  '商品同步',
  '补充话术',
  '会议次数',
  '会议日期',
  '软件登录使用',
  '是否有agent',
  '关注需求/功能',
  '对接情况备注',
  '未转化原因',
  '是否申请剔除',
  '剔除原因',
]);

const REFUND_HEADERS = Object.freeze([
  '退款客户',
  '退款时间',
  '回款时间',
  '退款金额',
  '销售',
  '+1管理',
  '扣除销售提成',
  '扣除管理提成',
]);

export const CUSTOMER_WORKBOOK_SCHEMA = Object.freeze({
  payments: Object.freeze({
    sheetName: '销售回款表明细',
    headers: PAYMENT_HEADERS,
    customerHeader: '福客系统负责人',
  }),
  trials: Object.freeze({
    sheetName: '试用转正式表',
    headers: TRIAL_HEADERS,
    customerHeader: '客户名（与后台负责人字段一致）',
  }),
  refunds: Object.freeze({
    sheetName: '退款明细',
    headers: REFUND_HEADERS,
    customerHeader: '退款客户',
  }),
});

/**
 * Customer matching key used by all three workbook sheets.
 * It intentionally performs only deterministic formatting normalization:
 * Unicode NFKC, invisible-character removal, all-whitespace removal and ASCII lowercase.
 */
export function normalizeCustomerName(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .normalize('NFKC')
    .replace(ZERO_WIDTH_PATTERN, '')
    .replace(ALL_WHITESPACE_PATTERN, '')
    .replace(ASCII_UPPERCASE_PATTERN, (letter) => letter.toLowerCase());
}

export function customerNamesMatch(left, right) {
  const leftKey = normalizeCustomerName(left);
  return Boolean(leftKey) && leftKey === normalizeCustomerName(right);
}

function displayText(value) {
  if (value === null || value === undefined) return null;
  const normalized = String(value)
    .normalize('NFKC')
    .replace(ZERO_WIDTH_PATTERN, '')
    .replace(ALL_WHITESPACE_PATTERN, ' ')
    .trim();
  return normalized || null;
}

function headerText(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[\ufeff]/gu, '').trim();
}

function hasCellValue(value) {
  return value !== null
    && value !== undefined
    && (typeof value !== 'string' || value.trim() !== '');
}

function decodeColumn(columnText) {
  let value = 0;
  for (const character of columnText.toUpperCase()) {
    value = value * 26 + character.charCodeAt(0) - 64;
  }
  return value - 1;
}

function encodeColumn(index) {
  let value = index + 1;
  let result = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

function sheetBounds(sheet) {
  const addresses = Object.keys(sheet || {})
    .filter((key) => !key.startsWith('!'))
    .map((key) => key.replace(/\$/g, '').match(/^([A-Za-z]+)(\d+)$/))
    .filter(Boolean)
    .map((match) => ({ column: decodeColumn(match[1]), row: Number(match[2]) - 1 }));
  if (!addresses.length) return null;
  return addresses.reduce((bounds, address) => ({
    minColumn: Math.min(bounds.minColumn, address.column),
    maxColumn: Math.max(bounds.maxColumn, address.column),
    minRow: Math.min(bounds.minRow, address.row),
    maxRow: Math.max(bounds.maxRow, address.row),
  }), {
    minColumn: Number.POSITIVE_INFINITY,
    maxColumn: -1,
    minRow: Number.POSITIVE_INFINITY,
    maxRow: -1,
  });
}

function cellValue(cell) {
  if (cell === null || cell === undefined) return null;
  if (typeof cell !== 'object' || cell instanceof Date) return cell;
  if (Object.hasOwn(cell, 'v')) return cell.v ?? null;
  if (Object.hasOwn(cell, 'w')) return cell.w ?? null;
  return null;
}

/** Accepts both a standard SheetJS sparse worksheet and row matrices used by unit tests. */
function sheetMatrix(sheet) {
  if (Array.isArray(sheet)) return sheet.map((row) => (Array.isArray(row) ? [...row] : []));
  const bounds = sheetBounds(sheet);
  if (!bounds) return [];
  const rows = [];
  for (let row = bounds.minRow; row <= bounds.maxRow; row += 1) {
    const values = [];
    for (let column = bounds.minColumn; column <= bounds.maxColumn; column += 1) {
      values.push(cellValue(sheet[`${encodeColumn(column)}${row + 1}`]));
    }
    rows.push(values);
  }
  return rows;
}

function findHeaderRow(matrix, schema) {
  const expected = new Set(schema.headers);
  let best = null;
  matrix.slice(0, 25).forEach((row, rowIndex) => {
    const headers = row.map(headerText);
    const score = headers.reduce((total, header) => total + Number(expected.has(header)), 0);
    if (!best || score > best.score) best = { rowIndex, headers, score };
  });
  return best?.score ? best : null;
}

function workbookSheetNames(workbook) {
  const declared = Array.isArray(workbook?.SheetNames) ? workbook.SheetNames : [];
  return declared.length ? [...declared] : Object.keys(workbook?.Sheets || {});
}

function invalidDate(errors, context, value) {
  errors.push({
    code: 'INVALID_DATE',
    ...context,
    message: `日期无法识别：${String(value)}`,
  });
  return null;
}

function parseDateValue(value, errors, context) {
  if (!hasCellValue(value)) return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
    if (date.getUTCFullYear() >= 2000 && date.getUTCFullYear() <= 2100) {
      return date.toISOString().slice(0, 10);
    }
    return invalidDate(errors, context, value);
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const utcDay = Math.round(value.getTime() / 86400000);
    return new Date(utcDay * 86400000).toISOString().slice(0, 10);
  }
  const text = displayText(value);
  const match = text?.match(/^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?:\s*日)?(?:[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/);
  if (!match) return invalidDate(errors, context, value);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) {
    return invalidDate(errors, context, value);
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseMoneyValue(value, warnings, context) {
  if (!hasCellValue(value)) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  let text = String(value).normalize('NFKC').trim();
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  const multiplier = /万元?$/.test(text) ? 10000 : 1;
  text = text
    .replace(/[，,\s]/g, '')
    .replace(/^[¥￥]/, '')
    .replace(/万元?$/, '')
    .replace(/元$/, '');
  const parsed = Number(text);
  if (Number.isFinite(parsed)) return (negative ? -parsed : parsed) * multiplier;
  warnings.push({
    code: 'INVALID_AMOUNT',
    ...context,
    message: `金额无法识别，已保留该行并把数值置空：${String(value)}`,
  });
  return null;
}

function schemaRows(workbook, schema, kind, errors, warnings) {
  const sheet = workbook?.Sheets?.[schema.sheetName];
  if (!sheet) {
    errors.push({
      code: 'MISSING_SHEET',
      sheetName: schema.sheetName,
      rowNumber: null,
      field: null,
      message: `缺少工作表：${schema.sheetName}`,
    });
    return { kind, rows: [], rejected: 0 };
  }
  const matrix = sheetMatrix(sheet);
  const detected = findHeaderRow(matrix, schema);
  if (!detected) {
    errors.push({
      code: 'HEADER_ROW_NOT_FOUND',
      sheetName: schema.sheetName,
      rowNumber: null,
      field: null,
      message: `工作表未识别到预期表头：${schema.sheetName}`,
    });
    return { kind, rows: [], rejected: 0 };
  }

  const indexes = new Map();
  detected.headers.forEach((header, index) => {
    if (!header) return;
    if (!indexes.has(header)) indexes.set(header, []);
    indexes.get(header).push(index);
  });
  let invalidSchema = false;
  for (const header of schema.headers) {
    const matches = indexes.get(header) || [];
    if (!matches.length) {
      invalidSchema = true;
      errors.push({
        code: 'MISSING_HEADER',
        sheetName: schema.sheetName,
        rowNumber: detected.rowIndex + 1,
        field: null,
        header,
        message: `工作表【${schema.sheetName}】缺少表头【${header}】`,
      });
    } else if (matches.length > 1) {
      invalidSchema = true;
      errors.push({
        code: 'DUPLICATE_HEADER',
        sheetName: schema.sheetName,
        rowNumber: detected.rowIndex + 1,
        field: null,
        header,
        message: `工作表【${schema.sheetName}】存在重复表头【${header}】`,
      });
    }
  }
  const expected = new Set(schema.headers);
  const unexpected = [...new Set(detected.headers.filter((header) => header && !expected.has(header)))];
  if (unexpected.length) {
    warnings.push({
      code: 'UNEXPECTED_HEADERS',
      sheetName: schema.sheetName,
      rowNumber: detected.rowIndex + 1,
      field: null,
      headers: unexpected,
      message: `工作表【${schema.sheetName}】包含未使用表头：${unexpected.join('、')}`,
    });
  }
  if (invalidSchema) return { kind, rows: [], rejected: 0 };

  const rows = [];
  let rejected = 0;
  for (let rowIndex = detected.rowIndex + 1; rowIndex < matrix.length; rowIndex += 1) {
    const sourceRow = matrix[rowIndex] || [];
    const hasExpectedValue = schema.headers.some((header) => hasCellValue(sourceRow[indexes.get(header)[0]]));
    if (!hasExpectedValue) continue;
    const raw = Object.fromEntries(schema.headers.map((header) => [header, sourceRow[indexes.get(header)[0]] ?? null]));
    const customerName = displayText(raw[schema.customerHeader]);
    const customerNameKey = normalizeCustomerName(raw[schema.customerHeader]);
    if (!customerNameKey || INVALID_CUSTOMER_KEYS.has(customerNameKey)) {
      rejected += 1;
      errors.push({
        code: 'BLANK_CUSTOMER_NAME',
        sheetName: schema.sheetName,
        rowNumber: rowIndex + 1,
        field: schema.customerHeader,
        message: `工作表【${schema.sheetName}】第 ${rowIndex + 1} 行客户名为空，已拒绝该行`,
      });
      continue;
    }
    rows.push({ raw, rowNumber: rowIndex + 1, customerName, customerNameKey });
  }
  return { kind, rows, rejected };
}

function mapPayment(entry, warnings, errors) {
  const { raw, rowNumber, customerName, customerNameKey } = entry;
  const sheetName = CUSTOMER_WORKBOOK_SCHEMA.payments.sheetName;
  const context = { sheetName, rowNumber, field: '需计算回款' };
  return {
    rowNumber,
    customerName,
    customerNameKey,
    statDate: parseDateValue(raw['发放日期'], errors, { sheetName, rowNumber, field: '发放日期' }),
    wechatGroupName: displayText(raw['企微客户群群名']),
    systemOwnerName: displayText(raw['福客系统负责人']),
    versionName: displayText(raw['版本']),
    orderNo: displayText(raw['订单号']),
    amountYuan: parseMoneyValue(raw['需计算回款'], warnings, context),
    remark: displayText(raw['备注']),
    trialConversion: displayText(raw['试用转正式']),
    salesName: displayText(raw['销售']),
    managerName: displayText(raw['上级']),
    purchaseType: displayText(raw['购买类型']),
    leadSource: displayText(raw['线索来源']),
  };
}

function mapTrial(entry, warnings, errors) {
  const { raw, rowNumber, customerName, customerNameKey } = entry;
  const sheetName = CUSTOMER_WORKBOOK_SCHEMA.trials.sheetName;
  return {
    rowNumber,
    customerName,
    customerNameKey,
    currentOwnerName: displayText(raw['姓名']),
    previousOwnerName: displayText(raw['前配置员是谁']),
    assignedDate: parseDateValue(raw['这个客户从几号开始接入你手上的'], errors, { sheetName, rowNumber, field: '这个客户从几号开始接入你手上的' }),
    salesName: displayText(raw['销售']),
    accountOpenedDate: parseDateValue(raw['开户日期'], errors, { sheetName, rowNumber, field: '开户日期' }),
    trialExpiryDate: parseDateValue(raw['试用到期日期'], errors, { sheetName, rowNumber, field: '试用到期日期' }),
    stopService: raw['是否停止服务'] ?? null,
    conversionProbability: raw['转化概率'] ?? null,
    upgradeDate: parseDateValue(raw['升级日期'], errors, { sheetName, rowNumber, field: '升级日期' }),
    purchasedVersion: displayText(raw['购买版本']),
    paymentAmountYuan: parseMoneyValue(raw['付款金额'], warnings, {
      sheetName,
      rowNumber,
      field: '付款金额',
    }),
    paymentDate: parseDateValue(raw['付款日期'], errors, { sheetName, rowNumber, field: '付款日期' }),
    transferDate: parseDateValue(raw['实际转接售中日期（落实到有售中具体人员接手的日期，进群）'], errors, { sheetName, rowNumber, field: '实际转接售中日期（落实到有售中具体人员接手的日期，进群）' }),
    raw,
  };
}

function mapRefund(entry, warnings, errors) {
  const { raw, rowNumber, customerName, customerNameKey } = entry;
  const sheetName = CUSTOMER_WORKBOOK_SCHEMA.refunds.sheetName;
  const amount = (field) => parseMoneyValue(raw[field], warnings, { sheetName, rowNumber, field });
  return {
    rowNumber,
    customerName,
    customerNameKey,
    refundDate: parseDateValue(raw['退款时间'], errors, { sheetName, rowNumber, field: '退款时间' }),
    paymentDate: parseDateValue(raw['回款时间'], errors, { sheetName, rowNumber, field: '回款时间' }),
    refundAmountYuan: amount('退款金额'),
    salesName: displayText(raw['销售']),
    managerName: displayText(raw['+1管理']),
    salesCommissionDeductionYuan: amount('扣除销售提成'),
    managerCommissionDeductionYuan: amount('扣除管理提成'),
  };
}

function addRequiredValueErrors(payments, trials, refunds, errors) {
  const add = (error) => {
    if (errors.some((item) => item.sheetName === error.sheetName
      && item.rowNumber === error.rowNumber
      && item.field === error.field)) return;
    errors.push(error);
  };
  for (const row of payments) {
    if (!row.statDate) add({ code: 'MISSING_PAYMENT_DATE', sheetName: CUSTOMER_WORKBOOK_SCHEMA.payments.sheetName, rowNumber: row.rowNumber, field: '发放日期', message: '发放日期不能为空或无法识别' });
    if (row.amountYuan == null) add({ code: 'MISSING_PAYMENT_AMOUNT', sheetName: CUSTOMER_WORKBOOK_SCHEMA.payments.sheetName, rowNumber: row.rowNumber, field: '需计算回款', message: '回款金额不能为空或无法识别' });
  }
  for (const row of trials) {
    if (!(row.accountOpenedDate || row.assignedDate || row.paymentDate || row.upgradeDate)) {
      add({ code: 'MISSING_TRIAL_START', sheetName: CUSTOMER_WORKBOOK_SCHEMA.trials.sheetName, rowNumber: row.rowNumber, field: '开户日期', message: '开户日期、接手日期、付款日期或升级日期至少填写一项有效日期' });
    }
    if (!row.trialExpiryDate) add({ code: 'MISSING_TRIAL_EXPIRY', sheetName: CUSTOMER_WORKBOOK_SCHEMA.trials.sheetName, rowNumber: row.rowNumber, field: '试用到期日期', message: '试用到期日期不能为空或无法识别' });
  }
  for (const row of refunds) {
    if (!row.refundDate) add({ code: 'MISSING_REFUND_DATE', sheetName: CUSTOMER_WORKBOOK_SCHEMA.refunds.sheetName, rowNumber: row.rowNumber, field: '退款时间', message: '退款时间不能为空或无法识别' });
    if (row.refundAmountYuan == null || Number(row.refundAmountYuan) <= 0) {
      add({ code: 'MISSING_REFUND_AMOUNT', sheetName: CUSTOMER_WORKBOOK_SCHEMA.refunds.sheetName, rowNumber: row.rowNumber, field: '退款金额', message: '退款金额必须是大于 0 的数字' });
    }
  }
}

function groupCustomers(payments, trials, refunds, warnings) {
  const groups = new Map();
  const append = (record, collection) => {
    let customer = groups.get(record.customerNameKey);
    if (!customer) {
      customer = {
        customerName: record.customerName,
        customerNameKey: record.customerNameKey,
        customerNames: [],
        payments: [],
        trials: [],
        refunds: [],
      };
      groups.set(record.customerNameKey, customer);
    }
    if (!customer.customerNames.includes(record.customerName)) customer.customerNames.push(record.customerName);
    customer[collection].push(record);
  };

  // Trial names are the page's primary display names, so they establish each group's canonical label.
  trials.forEach((record) => append(record, 'trials'));
  payments.forEach((record) => append(record, 'payments'));
  refunds.forEach((record) => append(record, 'refunds'));

  const customers = [...groups.values()].sort((left, right) => left.customerNameKey.localeCompare(right.customerNameKey, 'zh-CN'));
  customers.forEach((customer) => {
    if (customer.customerNames.length > 1) {
      warnings.push({
        code: 'NORMALIZED_NAME_VARIANTS',
        sheetName: null,
        rowNumber: null,
        field: null,
        customerNameKey: customer.customerNameKey,
        customerNames: [...customer.customerNames],
        message: `客户名经规则归一后精确匹配：${customer.customerNames.join(' / ')}`,
      });
    }
    if (!customer.trials.length && (customer.payments.length || customer.refunds.length)) {
      warnings.push({
        code: 'UNMATCHED_CUSTOMER',
        sheetName: null,
        rowNumber: null,
        field: null,
        customerNameKey: customer.customerNameKey,
        customerName: customer.customerName,
        message: `客户【${customer.customerName}】未在试用转正式表中找到精确匹配`,
      });
    }
  });
  return customers;
}

/**
 * Parse and exact-match the three business sheets from the supplied commission workbook.
 * The unrelated summary sheet is never treated as a data source.
 */
export function parseCustomerWorkbook(workbook) {
  const errors = [];
  const warnings = [];
  const targetSheetNames = new Set(Object.values(CUSTOMER_WORKBOOK_SCHEMA).map((schema) => schema.sheetName));
  const ignoredSheetNames = workbookSheetNames(workbook).filter((name) => !targetSheetNames.has(name));
  if (ignoredSheetNames.length) {
    warnings.push({
      code: 'IGNORED_SHEETS',
      sheetName: null,
      rowNumber: null,
      field: null,
      sheetNames: ignoredSheetNames,
      message: `以下工作表不参与客户数据匹配：${ignoredSheetNames.join('、')}`,
    });
  }

  const paymentSource = schemaRows(workbook, CUSTOMER_WORKBOOK_SCHEMA.payments, 'payments', errors, warnings);
  const trialSource = schemaRows(workbook, CUSTOMER_WORKBOOK_SCHEMA.trials, 'trials', errors, warnings);
  const refundSource = schemaRows(workbook, CUSTOMER_WORKBOOK_SCHEMA.refunds, 'refunds', errors, warnings);
  const payments = paymentSource.rows.map((entry) => mapPayment(entry, warnings, errors));
  const trials = trialSource.rows.map((entry) => mapTrial(entry, warnings, errors));
  const refunds = refundSource.rows.map((entry) => mapRefund(entry, warnings, errors));
  addRequiredValueErrors(payments, trials, refunds, errors);
  const customers = groupCustomers(payments, trials, refunds, warnings);
  const rejected = paymentSource.rejected + trialSource.rejected + refundSource.rejected;

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    rowCounts: {
      payments: payments.length,
      trials: trials.length,
      refunds: refunds.length,
      customers: customers.length,
      rejected,
    },
    customers,
    payments,
    trials,
    refunds,
  };
}
