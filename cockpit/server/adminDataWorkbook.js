import * as XLSX from 'xlsx';

import {
  ADMIN_DATA_WORKBOOK_SCHEMA,
  WORKBOOK_TEMPLATE_VERSION,
  validateAdminDataWorkbookMatrices,
} from '../src/lib/adminDataWorkbookSchema.js';

export const ADMIN_DATA_TEMPLATE_FILE_NAME = `CEO看板-全量数据模板-${WORKBOOK_TEMPLATE_VERSION}.xlsx`;
export const ADMIN_DATA_WORKBOOK_MAX_BYTES = 25 * 1024 * 1024;

export class AdminDataValidationError extends Error {
  constructor(message, { errors = [], rowCounts = {}, templateVersion = null, code = 'WORKBOOK_VALIDATION_FAILED', statusCode = 400 } = {}) {
    super(message);
    this.name = 'AdminDataValidationError';
    this.code = code;
    this.statusCode = statusCode;
    this.errors = errors;
    this.rowCounts = rowCounts;
    this.templateVersion = templateVersion;
  }
}

function workbookTooLarge(limitBytes) {
  return new AdminDataValidationError(
    `工作簿不能超过 ${Math.floor(limitBytes / 1024 / 1024)}MB`,
    { code: 'PAYLOAD_TOO_LARGE', statusCode: 413 },
  );
}

function templateRows(sheetName, headers, generatedAt) {
  if (sheetName !== '00_说明') return [headers];
  return [
    headers,
    ['template_version', WORKBOOK_TEMPLATE_VERSION],
    ['generated_at', generatedAt],
    ['usage', `所有 ${ADMIN_DATA_WORKBOOK_SCHEMA.length} 个工作表均为必需；无数据的工作表也必须保留完整表头。01_组织、03_渠道、04_渠道来源仅用于引用系统已有编码，不能新增、修改或停用基础资料；02_人员、05_产品版本按稳定编码维护，工作簿缺失项会停用。金额统一使用元。`],
  ];
}

export function createAdminDataTemplateBuffer({ generatedAt = new Date().toISOString() } = {}) {
  const workbook = XLSX.utils.book_new();
  for (const spec of ADMIN_DATA_WORKBOOK_SCHEMA) {
    const headers = spec.columns.map((item) => item.header);
    const worksheet = XLSX.utils.aoa_to_sheet(templateRows(spec.name, headers, generatedAt));
    worksheet['!cols'] = spec.columns.map((item) => ({ wch: Math.max(12, item.header.length * 2 + 2) }));
    XLSX.utils.book_append_sheet(workbook, worksheet, spec.name);
  }
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx', compression: true });
}

function asBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  throw new AdminDataValidationError('上传内容不是有效的二进制工作簿');
}

export function parseAdminDataWorkbook(input, { maxBytes = ADMIN_DATA_WORKBOOK_MAX_BYTES } = {}) {
  const buffer = asBuffer(input);
  if (!buffer.length) throw new AdminDataValidationError('上传的工作簿为空');
  if (buffer.length > maxBytes) throw workbookTooLarge(maxBytes);

  let workbook;
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true, cellFormula: false, raw: true });
  } catch (error) {
    throw new AdminDataValidationError(`无法读取 XLSX 工作簿：${error.message}`);
  }
  const matrices = Object.fromEntries(workbook.SheetNames.map((name) => [
    name,
    XLSX.utils.sheet_to_json(workbook.Sheets[name], {
      header: 1,
      blankrows: false,
      defval: null,
      raw: true,
    }),
  ]));
  const validated = validateAdminDataWorkbookMatrices(workbook.SheetNames, matrices);
  if (!validated.valid) {
    throw new AdminDataValidationError(`工作簿校验失败，共 ${validated.errors.length} 个问题`, validated);
  }
  return validated;
}

export function readBinaryRequest(req, limitBytes = ADMIN_DATA_WORKBOOK_MAX_BYTES) {
  return new Promise((resolve, reject) => {
    const contentLength = Number(req.headers?.['content-length']);
    if (Number.isFinite(contentLength) && contentLength > limitBytes) {
      req.resume?.();
      reject(workbookTooLarge(limitBytes));
      return;
    }
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > limitBytes) {
        chunks.length = 0;
        fail(workbookTooLarge(limitBytes));
        req.resume?.();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', fail);
  });
}

export function requestWorkbookFileName(req) {
  const raw = String(req.headers?.['x-file-name'] || '').trim();
  if (!raw) return 'admin-full-data.xlsx';
  try {
    return decodeURIComponent(raw).slice(0, 255);
  } catch {
    return raw.slice(0, 255);
  }
}
