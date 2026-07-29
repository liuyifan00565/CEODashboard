import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

import mysql from 'mysql2/promise';

import { verifyPassword } from './auth.js';
import {
  BusinessWriteLockError,
  acquireBusinessWriteLock,
  releaseBusinessWriteLock,
} from './businessWriteLock.js';
import { createDbConnection, dbConfigFromEnv, isPostgres, queryRows } from './db.js';
import { recordAdminAudit } from './adminData.js';
import { supersedeCorrectionsForDatasets } from './dailyDataCorrection.js';
import { readJsonBody, sendJson } from './maintenanceImport.js';
import { REQUIRED_SCHEMA_VERSIONS } from './migrationManifest.js';
import { EXTERNAL_OPENING_METRIC_TYPES } from './openingMetricTypes.js';

const SOURCE_MANIFEST_TABLE = 'admin_rollback_source_manifest';
const EXTERNAL_OPENING_TYPE_LIST = EXTERNAL_OPENING_METRIC_TYPES
  .map((type) => `'${type}'`)
  .join(', ');
const PREVIEW_TTL_MS = 30 * 60 * 1000;
const SOURCE_BATCH_SIZE = 250;
const SOURCE_INSERT_MAX_BYTES = 2 * 1024 * 1024;
const ROLLBACK_DAILY_DATASETS = Object.freeze([
  'revenue_daily',
  'revenue_order',
  'opening_daily',
  'version_sales_daily',
  'renewal_daily',
  'delivery_order',
]);
const ROLLBACK_DATASETS_BY_TABLE = Object.freeze({
  // Adding or removing the first/last order of a year can switch the canonical
  // revenue authority between order facts and the daily aggregate.
  fact_revenue_order: ['revenue_daily', 'revenue_order'],
  fact_revenue_channel_monthly: ['revenue_daily', 'revenue_order'],
  fact_revenue_monthly_override: ['revenue_daily', 'revenue_order'],
  fact_revenue_daily: ['revenue_daily'],
  fact_opening_account_daily: ['opening_daily'],
  fact_version_sales_daily: ['version_sales_daily'],
  fact_renewal_daily: ['renewal_daily'],
  fact_delivery_order: ['delivery_order'],
});

export function rollbackAffectedDailyDatasets(tables = []) {
  const affected = new Set();
  for (const table of tables) {
    if (Number(table?.total || 0) <= 0) continue;
    for (const dataset of ROLLBACK_DATASETS_BY_TABLE[String(table.table)] || []) affected.add(dataset);
  }
  return ROLLBACK_DAILY_DATASETS.filter((dataset) => affected.has(dataset));
}
const SOURCE_ENV_KEYS = Object.freeze([
  'ROLLBACK_DB_HOST',
  'ROLLBACK_DB_PORT',
  'ROLLBACK_DB_NAME',
  'ROLLBACK_DB_USERNAME',
  'ROLLBACK_DB_PASSWORD',
]);

const DIMENSIONS = Object.freeze({
  department: { table: 'dim_department', id: 'department_id', key: 'department_code' },
  staff: { table: 'dim_staff', id: 'staff_id', key: 'staff_code' },
  channel: { table: 'dim_channel', id: 'channel_id', key: 'channel_key' },
  source: { table: 'dim_channel_source', id: 'source_id', key: 'source_code' },
  version: { table: 'dim_product_version', id: 'version_id', key: 'version_key' },
});

const TABLES = Object.freeze([
  {
    table: 'fact_presale_trial_extension',
    label: '试用延期流水',
    mappings: {},
  },
  {
    table: 'fact_presale_trial_assignment',
    label: '试用负责人归属',
    mappings: { channel_id: 'channel', staff_id: 'staff' },
  },
  {
    table: 'fact_presale_trial_behavior',
    label: '试用行为流水',
    mappings: {},
  },
  {
    table: 'fact_customer_refund',
    label: '客户退款',
    mappings: { sales_staff_id: 'staff' },
  },
  {
    table: 'fact_revenue_order',
    label: '自营订单',
    mappings: {
      staff_id: 'staff',
      channel_id: 'channel',
      channel_source_id: 'source',
      version_id: 'version',
    },
  },
  {
    table: 'fact_revenue_channel_monthly',
    label: '公司月回款',
    mappings: { channel_id: 'channel' },
  },
  {
    table: 'fact_revenue_monthly_override',
    label: '组织月度完成',
    mappings: { department_id: 'department', channel_id: 'channel' },
  },
  {
    table: 'fact_renewal_daily',
    label: '续费日报',
    mappings: { channel_id: 'channel', version_id: 'version' },
  },
  {
    table: 'fact_version_sales_daily',
    label: '版本销售日报',
    mappings: { channel_id: 'channel', version_id: 'version' },
  },
  {
    table: 'fact_opening_account_daily',
    label: '业务开户日报',
    mappings: { channel_id: 'channel', staff_id: 'staff' },
    businessPredicate: (alias) => `(${alias}.opening_metric_type IS NULL OR ${alias}.opening_metric_type NOT IN (${EXTERNAL_OPENING_TYPE_LIST}))`,
    externalPredicate: (alias) => `${alias}.opening_metric_type IN (${EXTERNAL_OPENING_TYPE_LIST})`,
    remapOpeningId: true,
  },
  {
    table: 'fact_revenue_daily',
    label: '回款日报',
    mappings: {
      department_id: 'department',
      channel_id: 'channel',
      staff_id: 'staff',
      version_id: 'version',
    },
  },
  {
    table: 'fact_delivery_order',
    label: '交付订单',
    mappings: { engineer_id: 'staff' },
  },
  {
    table: 'fact_presale_trial',
    label: '售前试用',
    mappings: {
      channel_id: 'channel',
      config_owner_id: 'staff',
      expected_version_id: 'version',
      purchased_version_id: 'version',
    },
  },
  {
    table: 'biz_delivery_target_monthly',
    label: '交付月度目标',
    mappings: { engineer_id: 'staff' },
  },
  {
    table: 'biz_target_monthly',
    label: '经营月度目标',
    mappings: {
      department_id: 'department',
      staff_id: 'staff',
      channel_id: 'channel',
      version_id: 'version',
    },
  },
  {
    table: 'biz_channel_cost_monthly',
    label: '渠道月度成本',
    mappings: { channel_id: 'channel' },
  },
  {
    table: 'biz_labor_cost_monthly',
    label: '月度人力成本',
    mappings: { department_id: 'department' },
  },
]);

export const BUSINESS_ROLLBACK_TABLES = Object.freeze(TABLES.map((item) => item.table));
export const BUSINESS_ROLLBACK_PRESERVED = Object.freeze([
  '外部积分事实数据',
  '组织、人员、渠道与产品版本基础资料',
  '账号、会话、权限与审计记录',
  '数据库迁移、导入记录与 AI 配置',
]);

const INSERT_ORDER = Object.freeze([
  ...TABLES.slice(14).map((item) => item.table),
  'fact_presale_trial',
  'fact_delivery_order',
  'fact_revenue_daily',
  'fact_opening_account_daily',
  'fact_version_sales_daily',
  'fact_renewal_daily',
  'fact_revenue_monthly_override',
  'fact_revenue_channel_monthly',
  'fact_revenue_order',
  'fact_customer_refund',
  'fact_presale_trial_behavior',
  'fact_presale_trial_assignment',
  'fact_presale_trial_extension',
]);

class BusinessRollbackError extends Error {
  constructor(message, code, statusCode = 409) {
    super(message);
    this.name = 'BusinessRollbackError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function sha256(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

function quoteIdentifier(value) {
  const text = String(value || '');
  if (!/^[A-Za-z0-9_]+$/.test(text) || text.length > 64) {
    throw new BusinessRollbackError('回退恢复源标识非法', 'ROLLBACK_SOURCE_IDENTIFIER_INVALID');
  }
  return `\`${text}\``;
}

function rowValue(row, key) {
  return row?.[key] ?? row?.[key.toLowerCase()] ?? null;
}

function monthParts(monthKey) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(monthKey || ''));
  if (!match) throw new BusinessRollbackError('回退月份非法', 'ROLLBACK_MONTH_INVALID');
  return { year: Number(match[1]), month: Number(match[2]) };
}

function previousMonth(monthKey) {
  const { year, month } = monthParts(monthKey);
  const previousYear = month === 1 ? year - 1 : year;
  const previous = month === 1 ? 12 : month - 1;
  return `${previousYear}-${String(previous).padStart(2, '0')}`;
}

function monthLabel(monthKey) {
  const { year, month } = monthParts(monthKey);
  return `${year}年${month}月`;
}

function nextMonthStart(monthKey) {
  const { year, month } = monthParts(monthKey);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-01 00:00:00`;
}

function monthLastDay(monthKey) {
  const { year, month } = monthParts(monthKey);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function chinaCalendarMonth(now = Date.now()) {
  const timestamp = now instanceof Date ? now.getTime() : Number(now);
  const normalized = Number.isFinite(timestamp) ? timestamp : Date.now();
  return new Date(normalized + 8 * 3600 * 1000).toISOString().slice(0, 7);
}

export function adminDataRollbackWindow(now = Date.now()) {
  const currentMonth = chinaCalendarMonth(now);
  const rollbackMonth = previousMonth(currentMonth);
  const cutoffExclusive = nextMonthStart(rollbackMonth);
  return {
    currentMonth,
    currentMonthLabel: monthLabel(currentMonth),
    rollbackMonth,
    rollbackMonthLabel: monthLabel(rollbackMonth),
    cutoffExclusive,
    cutoffLabel: `${rollbackMonth}-${String(monthLastDay(rollbackMonth)).padStart(2, '0')} 23:59（北京时间）`,
    confirmation: `恢复到${monthLabel(rollbackMonth)}末`,
  };
}

function baseStatus(now) {
  return {
    ready: false,
    ...adminDataRollbackWindow(now),
    sourceId: null,
    preserved: [...BUSINESS_ROLLBACK_PRESERVED],
  };
}

export function rollbackSourceConfigFromEnv(env = process.env) {
  const values = Object.fromEntries(SOURCE_ENV_KEYS.map((key) => [key, String(env[key] || '').trim()]));
  if (SOURCE_ENV_KEYS.every((key) => !values[key])) return null;
  const missing = SOURCE_ENV_KEYS.filter((key) => !values[key]);
  if (missing.length) {
    throw new BusinessRollbackError(`恢复源配置不完整：缺少 ${missing.join(', ')}`, 'ROLLBACK_SOURCE_CONFIG_INCOMPLETE');
  }
  const port = Number(values.ROLLBACK_DB_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new BusinessRollbackError('恢复源端口非法', 'ROLLBACK_SOURCE_PORT_INVALID');
  }
  quoteIdentifier(values.ROLLBACK_DB_NAME);
  if (values.ROLLBACK_DB_USERNAME.toLowerCase() === 'root') {
    throw new BusinessRollbackError('恢复源必须使用只读专用账号，不能使用 root', 'ROLLBACK_SOURCE_ACCOUNT_UNSAFE');
  }
  return {
    host: values.ROLLBACK_DB_HOST,
    port,
    database: values.ROLLBACK_DB_NAME,
    user: values.ROLLBACK_DB_USERNAME,
    password: values.ROLLBACK_DB_PASSWORD,
    charset: 'utf8mb4',
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    jsonStrings: true,
    connectTimeout: 10_000,
  };
}

function createRollbackSourceConnection(config) {
  return mysql.createConnection(config);
}

function createRollbackTargetConnection() {
  if (isPostgres()) return createDbConnection();
  return mysql.createConnection({
    ...dbConfigFromEnv(),
    supportBigNumbers: true,
    bigNumberStrings: true,
    jsonStrings: true,
  });
}

function tableConfig(table) {
  const config = TABLES.find((item) => item.table === table);
  if (!config) throw new BusinessRollbackError(`回退表不在白名单：${table}`, 'ROLLBACK_TABLE_NOT_ALLOWED');
  return config;
}

function tablePredicate(config, alias) {
  return config.businessPredicate ? config.businessPredicate(alias) : '1 = 1';
}

function tableKey(metadata, table) {
  const keys = metadata.get(table)?.primaryKey || [];
  if (!keys.length) throw new BusinessRollbackError(`回退表缺少主键：${table}`, 'ROLLBACK_SCHEMA_PRIMARY_KEY_MISSING');
  return keys;
}

function restorableColumns(metadata, table) {
  const columns = metadata.get(table)?.columns || [];
  const writable = columns.filter((column) => !String(column.extra || '').toUpperCase().includes('GENERATED'));
  if (!writable.length) throw new BusinessRollbackError(`回退表没有可写列：${table}`, 'ROLLBACK_SCHEMA_COLUMNS_MISSING');
  return writable.map((column) => column.name);
}

function exactColumnEquality(metadata, table, column, leftAlias, rightAlias) {
  const item = metadata.get(table)?.columns.find((candidate) => candidate.name === column);
  const type = String(item?.type || '').toLowerCase();
  const left = `${leftAlias}.${quoteIdentifier(column)}`;
  const right = `${rightAlias}.${quoteIdentifier(column)}`;
  const requiresBinarySemantics = /(char|text|binary|blob|enum|set|json)/.test(type);
  return requiresBinarySemantics
    ? `(BINARY ${left} <=> BINARY ${right})`
    : `(${left} <=> ${right})`;
}

async function loadMetadata(connection, database, tableNames) {
  const placeholders = tableNames.map(() => '?').join(', ');
  const [tableRows, columnRows, keyRows] = await Promise.all([
    queryRows(
      connection,
      `SELECT TABLE_NAME, TABLE_TYPE, ENGINE
         FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN (${placeholders})`,
      [database, ...tableNames],
    ),
    queryRows(
      connection,
      `SELECT TABLE_NAME, COLUMN_NAME, ORDINAL_POSITION, COLUMN_TYPE, IS_NULLABLE,
              COLUMN_DEFAULT, EXTRA, GENERATION_EXPRESSION
         FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN (${placeholders})
        ORDER BY TABLE_NAME, ORDINAL_POSITION`,
      [database, ...tableNames],
    ),
    queryRows(
      connection,
      `SELECT TABLE_NAME, COLUMN_NAME, ORDINAL_POSITION
         FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = ? AND CONSTRAINT_NAME = 'PRIMARY'
          AND TABLE_NAME IN (${placeholders})
        ORDER BY TABLE_NAME, ORDINAL_POSITION`,
      [database, ...tableNames],
    ),
  ]);

  const metadata = new Map(tableNames.map((table) => [table, { columns: [], primaryKey: [] }]));
  for (const row of tableRows) {
    const table = rowValue(row, 'TABLE_NAME');
    metadata.get(table).tableType = rowValue(row, 'TABLE_TYPE');
    metadata.get(table).engine = rowValue(row, 'ENGINE');
  }
  for (const row of columnRows) {
    const table = rowValue(row, 'TABLE_NAME');
    metadata.get(table)?.columns.push({
      name: rowValue(row, 'COLUMN_NAME'),
      position: Number(rowValue(row, 'ORDINAL_POSITION')),
      type: rowValue(row, 'COLUMN_TYPE'),
      nullable: rowValue(row, 'IS_NULLABLE'),
      defaultValue: rowValue(row, 'COLUMN_DEFAULT'),
      extra: rowValue(row, 'EXTRA') || '',
      generation: rowValue(row, 'GENERATION_EXPRESSION') || '',
    });
  }
  for (const row of keyRows) {
    const table = rowValue(row, 'TABLE_NAME');
    metadata.get(table)?.primaryKey.push(rowValue(row, 'COLUMN_NAME'));
  }
  return metadata;
}

function schemaShape(metadata, tableNames) {
  return tableNames.map((table) => {
    const item = metadata.get(table);
    return {
      table,
      tableType: item?.tableType || null,
      engine: item?.engine || null,
      columns: item?.columns || [],
      primaryKey: item?.primaryKey || [],
    };
  });
}

function assertBaseTables(metadata, tableNames, sideLabel) {
  for (const table of tableNames) {
    const item = metadata.get(table);
    if (!item?.columns?.length || item.tableType !== 'BASE TABLE' || String(item.engine).toUpperCase() !== 'INNODB') {
      throw new BusinessRollbackError(`${sideLabel}缺少可事务恢复的业务表：${table}`, 'ROLLBACK_SCHEMA_TABLE_INVALID');
    }
    tableKey(metadata, table);
  }
}

function assertCompatibleShapes(liveMetadata, sourceMetadata) {
  for (const table of BUSINESS_ROLLBACK_TABLES) {
    const live = liveMetadata.get(table);
    const source = sourceMetadata.get(table);
    if (JSON.stringify(live?.columns || []) !== JSON.stringify(source?.columns || [])
      || JSON.stringify(live?.primaryKey || []) !== JSON.stringify(source?.primaryKey || [])) {
      throw new BusinessRollbackError(`恢复源与当前库表结构不一致：${table}`, 'ROLLBACK_SCHEMA_MISMATCH');
    }
  }
}

const EXPECTED_MIGRATION_MANIFEST_SHA256 = sha256(
  readFileSync(new URL('./migration-manifest.tsv', import.meta.url), 'utf8'),
);

async function assertSourceMigrations(connection) {
  const placeholders = REQUIRED_SCHEMA_VERSIONS.map(() => '?').join(', ');
  const rows = await queryRows(
    connection,
    `SELECT version FROM schema_migrations WHERE version IN (${placeholders})`,
    REQUIRED_SCHEMA_VERSIONS,
  );
  const applied = new Set(rows.map((row) => String(row.version)));
  const missing = REQUIRED_SCHEMA_VERSIONS.filter((version) => !applied.has(version));
  if (missing.length) {
    throw new BusinessRollbackError(`恢复源结构未升级到当前版本，缺少：${missing.join(', ')}`, 'ROLLBACK_SOURCE_MIGRATION_MISSING');
  }
}

async function loadSourceManifest(connection, window) {
  let rows;
  try {
    rows = await queryRows(
      connection,
      `SELECT manifest_id, restore_month,
              DATE_FORMAT(cutoff_exclusive, '%Y-%m-%d %H:%i:%s') AS cutoff_exclusive,
              backup_sha256, migration_manifest_sha256, restore_method,
              prepared_at, is_verified
         FROM ${quoteIdentifier(SOURCE_MANIFEST_TABLE)}
        ORDER BY prepared_at DESC
        LIMIT 1`,
    );
  } catch (error) {
    throw new BusinessRollbackError(`恢复源尚未完成校验：${error.message}`, 'ROLLBACK_SOURCE_MANIFEST_MISSING');
  }
  const manifest = rows[0];
  if (!manifest || Number(manifest.is_verified) !== 1) {
    throw new BusinessRollbackError('恢复源没有已校验的恢复点', 'ROLLBACK_SOURCE_NOT_VERIFIED');
  }
  if (String(manifest.restore_month) !== window.rollbackMonth
    || String(manifest.cutoff_exclusive) !== window.cutoffExclusive) {
    throw new BusinessRollbackError(
      `恢复源月份不匹配：需要 ${window.rollbackMonth} 月末，当前为 ${manifest.restore_month || '未知'}`,
      'ROLLBACK_SOURCE_MONTH_MISMATCH',
    );
  }
  if (!/^[a-f0-9]{64}$/i.test(String(manifest.backup_sha256 || ''))) {
    throw new BusinessRollbackError('恢复源未绑定有效的备份 SHA256', 'ROLLBACK_SOURCE_BACKUP_HASH_INVALID');
  }
  if (String(manifest.migration_manifest_sha256 || '').toLowerCase() !== EXPECTED_MIGRATION_MANIFEST_SHA256) {
    throw new BusinessRollbackError('恢复源迁移清单与当前版本不一致', 'ROLLBACK_SOURCE_MANIFEST_HASH_MISMATCH');
  }
  return {
    sourceId: String(manifest.manifest_id),
    restoreMonth: String(manifest.restore_month),
    cutoffExclusive: String(manifest.cutoff_exclusive),
    backupSha256: String(manifest.backup_sha256).toLowerCase(),
    migrationManifestSha256: String(manifest.migration_manifest_sha256).toLowerCase(),
    restoreMethod: String(manifest.restore_method || ''),
    preparedAt: manifest.prepared_at,
  };
}

async function databaseIdentity(connection) {
  const rows = await queryRows(
    connection,
    `SELECT DATABASE() AS database_name,
            @@server_uuid AS server_uuid,
            @@GLOBAL.read_only AS read_only,
            @@GLOBAL.super_read_only AS super_read_only,
            @@SESSION.foreign_key_checks AS foreign_key_checks`,
  );
  const row = rows[0] || {};
  return {
    database: String(rowValue(row, 'database_name') || ''),
    serverUuid: String(rowValue(row, 'server_uuid') || ''),
    readOnly: Number(rowValue(row, 'read_only') || 0),
    superReadOnly: Number(rowValue(row, 'super_read_only') || 0),
    foreignKeyChecks: Number(rowValue(row, 'foreign_key_checks') || 0),
  };
}

async function assertSourceReadOnly(connection) {
  const grants = await queryRows(connection, 'SHOW GRANTS FOR CURRENT_USER()');
  const allowed = new Set(['USAGE', 'SELECT', 'SHOW VIEW']);
  for (const row of grants) {
    const grant = String(Object.values(row)[0] || '');
    const match = /^GRANT\s+(.+?)\s+ON\s+/i.exec(grant);
    if (!match) {
      throw new BusinessRollbackError('恢复源账号授权无法确认为只读', 'ROLLBACK_SOURCE_GRANTS_UNSAFE');
    }
    const privileges = match[1].split(',').map((value) => value.trim().toUpperCase());
    if (privileges.some((privilege) => !allowed.has(privilege))) {
      throw new BusinessRollbackError('恢复源账号拥有写入或管理权限', 'ROLLBACK_SOURCE_GRANTS_UNSAFE');
    }
  }
}

async function assertNoUnsafeSchemaObjects(connection, liveDatabase) {
  const placeholders = BUSINESS_ROLLBACK_TABLES.map(() => '?').join(', ');
  const triggers = await queryRows(
    connection,
    `SELECT TRIGGER_NAME, EVENT_OBJECT_TABLE
       FROM INFORMATION_SCHEMA.TRIGGERS
      WHERE TRIGGER_SCHEMA = ? AND EVENT_OBJECT_TABLE IN (${placeholders})`,
    [liveDatabase, ...BUSINESS_ROLLBACK_TABLES],
  );
  if (triggers.length) {
    throw new BusinessRollbackError('业务表存在触发器，无法保证选择性回退安全', 'ROLLBACK_SCHEMA_TRIGGER_PRESENT');
  }
  const reverseReferences = await queryRows(
    connection,
    `SELECT TABLE_SCHEMA, TABLE_NAME, REFERENCED_TABLE_NAME
       FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
      WHERE REFERENCED_TABLE_SCHEMA = ?
        AND REFERENCED_TABLE_NAME IN (${placeholders})
        AND NOT (TABLE_SCHEMA = ? AND TABLE_NAME IN (${placeholders}))`,
    [liveDatabase, ...BUSINESS_ROLLBACK_TABLES, liveDatabase, ...BUSINESS_ROLLBACK_TABLES],
  );
  if (reverseReferences.length) {
    const reference = reverseReferences[0];
    throw new BusinessRollbackError(
      `非回退表 ${(reference.TABLE_SCHEMA || reference.table_schema)}.${reference.TABLE_NAME || reference.table_name} 引用了业务表 ${reference.REFERENCED_TABLE_NAME || reference.referenced_table_name}`,
      'ROLLBACK_SCHEMA_EXTERNAL_REFERENCE',
    );
  }
}

function requiredMetadataTables() {
  return [...BUSINESS_ROLLBACK_TABLES, ...new Set(Object.values(DIMENSIONS).map((item) => item.table))];
}

async function loadDimensionMappings(liveConnection, sourceConnection) {
  const mappings = {};
  for (const [name, dimension] of Object.entries(DIMENSIONS)) {
    const table = quoteIdentifier(dimension.table);
    const id = quoteIdentifier(dimension.id);
    const key = quoteIdentifier(dimension.key);
    const sourceRows = await queryRows(sourceConnection, `SELECT ${id} AS id, ${key} AS stable_key FROM ${table}`);
    const liveRows = await queryRows(liveConnection, `SELECT ${id} AS id, ${key} AS stable_key FROM ${table}`);
    const sourceIdToKey = new Map();
    const liveKeyToId = new Map();
    for (const row of sourceRows) {
      const idValue = String(row.id);
      const stableKey = row.stable_key == null ? null : String(row.stable_key);
      if (!stableKey || sourceIdToKey.has(idValue)) {
        throw new BusinessRollbackError(`恢复源基础资料稳定编码无效：${dimension.table}`, 'ROLLBACK_DIMENSION_KEY_INVALID');
      }
      sourceIdToKey.set(idValue, stableKey);
    }
    for (const row of liveRows) {
      const stableKey = row.stable_key == null ? null : String(row.stable_key);
      if (!stableKey || liveKeyToId.has(stableKey)) {
        throw new BusinessRollbackError(`当前基础资料稳定编码无效：${dimension.table}`, 'ROLLBACK_DIMENSION_KEY_INVALID');
      }
      liveKeyToId.set(stableKey, row.id);
    }
    mappings[name] = { sourceIdToKey, liveKeyToId };
  }
  return mappings;
}

async function buildDualRollbackContext(liveConnection, sourceConnection, {
  sourceConfig,
  now = Date.now(),
} = {}) {
  const [liveIdentity, sourceIdentity] = await Promise.all([
    databaseIdentity(liveConnection),
    databaseIdentity(sourceConnection),
  ]);
  if (!liveIdentity.database || !sourceIdentity.database
    || sourceIdentity.database !== sourceConfig.database
    || !liveIdentity.serverUuid || !sourceIdentity.serverUuid
    || liveIdentity.serverUuid === sourceIdentity.serverUuid) {
    throw new BusinessRollbackError('恢复源必须是与生产库不同的独立 MySQL 实例', 'ROLLBACK_SOURCE_NOT_ISOLATED');
  }
  if (sourceIdentity.readOnly !== 1 || sourceIdentity.superReadOnly !== 1) {
    throw new BusinessRollbackError('恢复源尚未冻结为只读实例', 'ROLLBACK_SOURCE_NOT_READ_ONLY');
  }
  if (liveIdentity.foreignKeyChecks !== 1) {
    throw new BusinessRollbackError('生产库外键校验未开启，禁止执行回退', 'ROLLBACK_FOREIGN_KEY_CHECKS_DISABLED');
  }
  await assertSourceReadOnly(sourceConnection);
  const window = adminDataRollbackWindow(now);
  const manifest = await loadSourceManifest(sourceConnection, window);
  await assertSourceMigrations(sourceConnection);

  const metadataTables = requiredMetadataTables();
  const [liveMetadata, sourceMetadata] = await Promise.all([
    loadMetadata(liveConnection, liveIdentity.database, metadataTables),
    loadMetadata(sourceConnection, sourceIdentity.database, metadataTables),
  ]);
  assertBaseTables(liveMetadata, metadataTables, '当前库');
  assertBaseTables(sourceMetadata, metadataTables, '恢复源');
  assertCompatibleShapes(liveMetadata, sourceMetadata);
  await assertNoUnsafeSchemaObjects(liveConnection, liveIdentity.database);
  const dimensionMappings = await loadDimensionMappings(liveConnection, sourceConnection);

  const schemaSignature = sha256(JSON.stringify({
    live: schemaShape(liveMetadata, metadataTables),
    source: schemaShape(sourceMetadata, metadataTables),
  }));
  return {
    liveDatabase: liveIdentity.database,
    sourceDatabase: sourceIdentity.database,
    liveMetadata,
    sourceMetadata,
    dimensionMappings,
    manifest,
    schemaSignature,
    stageTables: new Map(),
    ...window,
  };
}

async function assertDimensionMappings(sourceConnection, context) {
  for (const config of TABLES) {
    for (const [column, dimensionName] of Object.entries(config.mappings || {})) {
      const rows = await queryRows(
        sourceConnection,
        `SELECT DISTINCT s.${quoteIdentifier(column)} AS source_id
           FROM ${quoteIdentifier(config.table)} s
          WHERE ${tablePredicate(config, 's')} AND s.${quoteIdentifier(column)} IS NOT NULL`,
      );
      const mapping = context.dimensionMappings[dimensionName];
      for (const row of rows) {
        const stableKey = mapping.sourceIdToKey.get(String(row.source_id));
        if (!stableKey || !mapping.liveKeyToId.has(stableKey)) {
          throw new BusinessRollbackError(
            `恢复源 ${config.label} 引用了当前基础资料中不存在的稳定编码`,
            'ROLLBACK_DIMENSION_MAPPING_MISSING',
          );
        }
      }
    }
  }
}

function negativeId(id) {
  const value = String(id);
  if (!/^-?\d+$/.test(value)) {
    throw new BusinessRollbackError('业务开户主键不是有效整数', 'ROLLBACK_OPENING_ID_INVALID');
  }
  return `-${value.replace(/^-/, '')}`;
}

async function externalOpeningIds(connection, context) {
  const config = tableConfig('fact_opening_account_daily');
  const live = quoteIdentifier(context.liveDatabase);
  const table = quoteIdentifier(config.table);
  const rows = await queryRows(
    connection,
    `SELECT external_row.id AS id
       FROM ${live}.${table} external_row
      WHERE ${config.externalPredicate('external_row')}`,
  );
  return new Set(rows.map((row) => String(row.id)));
}

async function assertOpeningIdRemapSafety(liveConnection, sourceConnection, context) {
  const config = tableConfig('fact_opening_account_daily');
  const externalIds = await externalOpeningIds(liveConnection, context);
  if (!externalIds.size) return externalIds;
  const candidates = [...new Set([...externalIds, ...[...externalIds].map(negativeId)])];
  const sourceIds = new Set();
  for (let offset = 0; offset < candidates.length; offset += 500) {
    const chunk = candidates.slice(offset, offset + 500);
    const rows = await queryRows(
      sourceConnection,
      `SELECT s.id AS id FROM ${quoteIdentifier(config.table)} s
        WHERE ${tablePredicate(config, 's')} AND s.id IN (${chunk.map(() => '?').join(', ')})`,
      chunk,
    );
    for (const row of rows) sourceIds.add(String(row.id));
  }
  for (const id of externalIds) {
    if (!sourceIds.has(id)) continue;
    const remapped = negativeId(id);
    if (id.startsWith('-') || externalIds.has(remapped) || sourceIds.has(remapped)) {
      throw new BusinessRollbackError('业务开户行与积分开户行主键冲突且无法安全重映射', 'ROLLBACK_OPENING_ID_CONFLICT');
    }
  }
  return externalIds;
}

function normalizedSourceRow(context, config, row, openingState) {
  const normalized = { ...row };
  for (const [column, dimensionName] of Object.entries(config.mappings || {})) {
    if (normalized[column] == null) continue;
    const mapping = context.dimensionMappings[dimensionName];
    const stableKey = mapping.sourceIdToKey.get(String(normalized[column]));
    if (!stableKey || !mapping.liveKeyToId.has(stableKey)) {
      throw new BusinessRollbackError(
        `恢复源 ${config.label} 引用了当前基础资料中不存在的稳定编码`,
        'ROLLBACK_DIMENSION_MAPPING_MISSING',
      );
    }
    normalized[column] = mapping.liveKeyToId.get(stableKey);
  }
  if (config.remapOpeningId) {
    const sourceId = String(normalized.id);
    if (openingState.externalIds.has(sourceId)) normalized.id = negativeId(sourceId);
    const outputId = String(normalized.id);
    if (openingState.externalIds.has(outputId) || openingState.stagedIds.has(outputId)) {
      throw new BusinessRollbackError('业务开户行与积分开户行主键冲突且无法安全重映射', 'ROLLBACK_OPENING_ID_CONFLICT');
    }
    openingState.stagedIds.add(outputId);
  }
  for (const column of restorableColumns(context.sourceMetadata, config.table)) {
    const metadata = context.sourceMetadata.get(config.table)?.columns.find((item) => item.name === column);
    if (String(metadata?.type || '').toLowerCase() === 'json'
      && normalized[column] != null && typeof normalized[column] === 'object') {
      normalized[column] = JSON.stringify(normalized[column]);
    }
  }
  return normalized;
}

function approximateRowBytes(row, columns) {
  return columns.reduce((total, column) => total + Buffer.byteLength(String(row[column] ?? ''), 'utf8') + 16, 0);
}

async function insertStageRows(connection, stageTable, columns, rows) {
  let chunk = [];
  let bytes = 0;
  async function flush() {
    if (!chunk.length) return;
    const placeholders = chunk.map(() => `(${columns.map(() => '?').join(', ')})`).join(', ');
    const params = chunk.flatMap((row) => columns.map((column) => row[column]));
    await connection.execute(
      `INSERT INTO ${quoteIdentifier(stageTable)} (${columns.map(quoteIdentifier).join(', ')}) VALUES ${placeholders}`,
      params,
    );
    chunk = [];
    bytes = 0;
  }
  for (const row of rows) {
    const rowBytes = approximateRowBytes(row, columns);
    if (chunk.length && (chunk.length >= SOURCE_BATCH_SIZE || bytes + rowBytes > SOURCE_INSERT_MAX_BYTES)) await flush();
    chunk.push(row);
    bytes += rowBytes;
  }
  await flush();
}

async function stageRollbackSource(liveConnection, sourceConnection, context) {
  if (context.stageTables.size) return;
  await assertDimensionMappings(sourceConnection, context);
  const externalIds = await assertOpeningIdRemapSafety(liveConnection, sourceConnection, context);
  const openingState = { externalIds, stagedIds: new Set() };
  const token = randomUUID().replaceAll('-', '').slice(0, 12);
  for (const [index, config] of TABLES.entries()) {
    const stageTable = `tmp_br_${token}_${index}`;
    await liveConnection.execute(
      `CREATE TEMPORARY TABLE ${quoteIdentifier(stageTable)} LIKE ${quoteIdentifier(context.liveDatabase)}.${quoteIdentifier(config.table)}`,
    );
    context.stageTables.set(config.table, stageTable);
    const columns = restorableColumns(context.sourceMetadata, config.table);
    const keys = tableKey(context.sourceMetadata, config.table);
    let offset = 0;
    while (true) {
      const rows = await queryRows(
        sourceConnection,
        `SELECT ${columns.map((column) => `s.${quoteIdentifier(column)}`).join(', ')}
           FROM ${quoteIdentifier(config.table)} s
          WHERE ${tablePredicate(config, 's')}
          ORDER BY ${keys.map((key) => `s.${quoteIdentifier(key)}`).join(', ')}
          LIMIT ${SOURCE_BATCH_SIZE} OFFSET ${offset}`,
      );
      if (!rows.length) break;
      const normalized = rows.map((row) => normalizedSourceRow(context, config, row, openingState));
      await insertStageRows(liveConnection, stageTable, columns, normalized);
      offset += rows.length;
      if (rows.length < SOURCE_BATCH_SIZE) break;
    }
  }
}

function fingerprintExpressions(alias, columns) {
  const json = `CAST(JSON_ARRAY(${columns.map((column) => `${alias}.${quoteIdentifier(column)}`).join(', ')}) AS CHAR)`;
  return {
    xor: `COALESCE(BIT_XOR(CAST(CONV(SUBSTRING(SHA2(${json}, 256), 1, 16), 16, 10) AS UNSIGNED)), 0)`,
    sum: `COALESCE(SUM(CRC32(${json})), 0)`,
  };
}

async function tableDifference(connection, context, config) {
  const live = quoteIdentifier(context.liveDatabase);
  const table = quoteIdentifier(config.table);
  const stage = quoteIdentifier(context.stageTables.get(config.table));
  const columns = restorableColumns(context.liveMetadata, config.table);
  const keys = tableKey(context.liveMetadata, config.table);
  const join = keys.map((key) => exactColumnEquality(context.liveMetadata, config.table, key, 'l', 's')).join(' AND ');
  const firstKey = quoteIdentifier(keys[0]);
  const compareColumns = columns.filter((column) => !keys.includes(column));
  const changed = compareColumns.length
    ? compareColumns.map((column) => `NOT ${exactColumnEquality(context.liveMetadata, config.table, column, 'l', 's')}`).join(' OR ')
    : 'FALSE';
  const liveFingerprint = fingerprintExpressions('live_rows', columns);
  const sourceFingerprint = fingerprintExpressions('source_rows', columns);
  const liveRows = await queryRows(
    connection,
    `SELECT COUNT(*) AS row_count,
            CONCAT(COUNT(*), ':', ${liveFingerprint.xor}, ':', ${liveFingerprint.sum}) AS fingerprint
       FROM ${live}.${table} live_rows
      WHERE ${tablePredicate(config, 'live_rows')}`,
  );
  const sourceRows = await queryRows(
    connection,
    `SELECT COUNT(*) AS row_count,
            CONCAT(COUNT(*), ':', ${sourceFingerprint.xor}, ':', ${sourceFingerprint.sum}) AS fingerprint
       FROM ${stage} source_rows`,
  );
  const removeRows = await queryRows(
    connection,
    `SELECT COUNT(*) AS row_count
       FROM ${live}.${table} l
       LEFT JOIN ${stage} s ON ${join}
      WHERE ${tablePredicate(config, 'l')} AND s.${firstKey} IS NULL`,
  );
  const restoreRows = await queryRows(
    connection,
    `SELECT COUNT(*) AS row_count
       FROM ${stage} s
       LEFT JOIN ${live}.${table} l ON ${join} AND ${tablePredicate(config, 'l')}
      WHERE l.${firstKey} IS NULL`,
  );
  const modifiedRows = await queryRows(
    connection,
    `SELECT COUNT(*) AS row_count
       FROM ${stage} s
       INNER JOIN ${live}.${table} l ON ${join}
      WHERE ${tablePredicate(config, 'l')} AND (${changed})`,
  );
  const removeAdded = Number(removeRows[0]?.row_count || 0);
  const restoreModified = Number(modifiedRows[0]?.row_count || 0);
  const restoreDeleted = Number(restoreRows[0]?.row_count || 0);
  return {
    table: config.table,
    label: config.label,
    currentRows: Number(liveRows[0]?.row_count || 0),
    sourceRows: Number(sourceRows[0]?.row_count || 0),
    removeAdded,
    restoreModified,
    restoreDeleted,
    total: removeAdded + restoreModified + restoreDeleted,
    liveFingerprint: String(liveRows[0]?.fingerprint || '0:0:0'),
    sourceFingerprint: String(sourceRows[0]?.fingerprint || '0:0:0'),
  };
}

async function openingExternalFingerprint(connection, context) {
  const config = tableConfig('fact_opening_account_daily');
  const live = quoteIdentifier(context.liveDatabase);
  const table = quoteIdentifier(config.table);
  const columns = restorableColumns(context.liveMetadata, config.table);
  const fingerprint = fingerprintExpressions('external_rows', columns);
  const rows = await queryRows(
    connection,
    `SELECT CONCAT(COUNT(*), ':', ${fingerprint.xor}, ':', ${fingerprint.sum}) AS fingerprint
       FROM ${live}.${table} external_rows
      WHERE ${config.externalPredicate('external_rows')}`,
  );
  return String(rows[0]?.fingerprint || '0:0:0');
}

async function buildPreview(liveConnection, sourceConnection, context) {
  await stageRollbackSource(liveConnection, sourceConnection, context);
  const internalTables = [];
  for (const config of TABLES) internalTables.push(await tableDifference(liveConnection, context, config));
  const tables = internalTables.map((table) => ({
    table: table.table,
    label: table.label,
    currentRows: table.currentRows,
    sourceRows: table.sourceRows,
    removeAdded: table.removeAdded,
    restoreModified: table.restoreModified,
    restoreDeleted: table.restoreDeleted,
    total: table.total,
  }));
  const summary = tables.reduce((result, table) => ({
    removeAdded: result.removeAdded + table.removeAdded,
    restoreModified: result.restoreModified + table.restoreModified,
    restoreDeleted: result.restoreDeleted + table.restoreDeleted,
    total: result.total + table.total,
  }), { removeAdded: 0, restoreModified: 0, restoreDeleted: 0, total: 0 });
  const externalOpeningFingerprint = await openingExternalFingerprint(liveConnection, context);
  const stateDigest = sha256(JSON.stringify({
    sourceId: context.manifest.sourceId,
    sourceMonth: context.rollbackMonth,
    schemaSignature: context.schemaSignature,
    tables: internalTables,
  }));
  return { tables, summary, stateDigest, externalOpeningFingerprint };
}

async function lockAndRequireRollbackPermission(connection, actorUserId) {
  const rows = await queryRows(
    connection,
    `SELECT u.password_hash, u.is_enabled, u.must_change_password,
            r.role_key, r.can_clear_data
       FROM dim_user u
       INNER JOIN dim_role r ON r.role_key = u.role
      WHERE u.user_id = ?
      LIMIT 1
      FOR UPDATE`,
    [actorUserId],
  );
  const actor = rows[0];
  if (!actor || Number(actor.is_enabled) !== 1 || Number(actor.must_change_password) !== 0
    || actor.role_key !== 'super_admin' || Number(actor.can_clear_data) !== 1) {
    throw new BusinessRollbackError('当前账号无此操作权限', 'ADMIN_PERMISSION_REVOKED', 403);
  }
  return actor;
}

async function safeReleaseLock(connection) {
  try { await releaseBusinessWriteLock(connection); } catch { /* connection close releases it */ }
}

async function safeEnd(connection) {
  try { await connection?.end?.(); } catch { /* request result wins */ }
}

async function safeRollback(connection) {
  try { await connection?.rollback?.(); } catch { /* original error wins */ }
}

async function configureRollbackSession(connection) {
  await connection.execute("SET SESSION time_zone = '+00:00'");
}

async function beginReadOnlySourceSnapshot(connection) {
  await connection.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await connection.execute('SET TRANSACTION READ ONLY');
  await connection.beginTransaction();
}

async function beginSerializableTargetTransaction(connection) {
  await connection.execute('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
  await connection.beginTransaction();
}

function parseMetadata(value) {
  if (value == null) return null;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return null; }
}

export async function getAdminDataRollbackStatus({
  now = Date.now(),
  env = process.env,
  connectionFactory = createRollbackTargetConnection,
  sourceConnectionFactory = createRollbackSourceConnection,
} = {}) {
  const status = baseStatus(now);
  let sourceConfig;
  try {
    sourceConfig = rollbackSourceConfigFromEnv(env);
  } catch (error) {
    return { ...status, code: error.code || 'ROLLBACK_SOURCE_CONFIG_INVALID', message: error.message };
  }
  if (!sourceConfig) {
    return { ...status, code: 'ROLLBACK_SOURCE_NOT_CONFIGURED', message: '尚未接入上月月末备份恢复源，当前无法回退。' };
  }
  let connection;
  let sourceConnection;
  let sourceTransactionStarted = false;
  try {
    connection = await connectionFactory();
    sourceConnection = await sourceConnectionFactory(sourceConfig);
    await configureRollbackSession(connection);
    await configureRollbackSession(sourceConnection);
    await beginReadOnlySourceSnapshot(sourceConnection);
    sourceTransactionStarted = true;
    const context = await buildDualRollbackContext(connection, sourceConnection, { sourceConfig, now });
    await assertDimensionMappings(sourceConnection, context);
    await assertOpeningIdRemapSafety(connection, sourceConnection, context);
    return {
      ...status,
      ready: true,
      sourceId: context.manifest.sourceId,
      preparedAt: context.manifest.preparedAt,
      message: '独立备份恢复源已通过实例隔离、只读、结构、月份和基础资料映射校验。',
    };
  } catch (error) {
    return {
      ...status,
      code: error.code || 'ROLLBACK_SOURCE_CHECK_FAILED',
      message: error.message || '恢复源校验失败',
    };
  } finally {
    if (sourceTransactionStarted) await safeRollback(sourceConnection);
    await safeEnd(sourceConnection);
    await safeEnd(connection);
  }
}

export async function previewAdminDataRollback({
  actorUserId,
  now = Date.now(),
  env = process.env,
  connectionFactory = createRollbackTargetConnection,
  sourceConnectionFactory = createRollbackSourceConnection,
} = {}) {
  const sourceConfig = rollbackSourceConfigFromEnv(env);
  if (!sourceConfig) throw new BusinessRollbackError('尚未接入上月月末备份恢复源', 'ROLLBACK_SOURCE_NOT_CONFIGURED');
  let connection;
  let sourceConnection;
  let locked = false;
  let transactionStarted = false;
  let sourceTransactionStarted = false;
  try {
    connection = await connectionFactory();
    sourceConnection = await sourceConnectionFactory(sourceConfig);
    await configureRollbackSession(connection);
    await configureRollbackSession(sourceConnection);
    await beginReadOnlySourceSnapshot(sourceConnection);
    sourceTransactionStarted = true;
    locked = await acquireBusinessWriteLock(connection, 0);
    if (!locked) throw new BusinessWriteLockError();
    await beginSerializableTargetTransaction(connection);
    transactionStarted = true;
    await lockAndRequireRollbackPermission(connection, actorUserId);
    const context = await buildDualRollbackContext(connection, sourceConnection, { sourceConfig, now });
    const preview = await buildPreview(connection, sourceConnection, context);
    const previewId = randomUUID();
    const createdAt = new Date(now).toISOString();
    const expiresAt = new Date(Number(now) + PREVIEW_TTL_MS).toISOString();
    const metadata = {
      version: 2,
      previewId,
      actorUserId: String(actorUserId),
      sourceId: context.manifest.sourceId,
      sourceDatabase: context.sourceDatabase,
      currentMonth: context.currentMonth,
      rollbackMonth: context.rollbackMonth,
      cutoffExclusive: context.cutoffExclusive,
      backupSha256: context.manifest.backupSha256,
      confirmation: context.confirmation,
      schemaSignature: context.schemaSignature,
      stateDigest: preview.stateDigest,
      createdAt,
      expiresAt,
      summary: preview.summary,
      tables: preview.tables,
    };
    await recordAdminAudit(connection, {
      actorUserId,
      actionType: 'preview_business_rollback',
      status: 'success',
      targetType: 'business_rollback',
      targetId: previewId,
      metadata,
    });
    await connection.commit();
    transactionStarted = false;
    return {
      previewId,
      confirmation: context.confirmation,
      currentMonth: context.currentMonth,
      currentMonthLabel: context.currentMonthLabel,
      rollbackMonth: context.rollbackMonth,
      rollbackMonthLabel: context.rollbackMonthLabel,
      cutoffLabel: context.cutoffLabel,
      sourceId: context.manifest.sourceId,
      expiresAt,
      preserved: [...BUSINESS_ROLLBACK_PRESERVED],
      summary: preview.summary,
      tables: preview.tables,
    };
  } catch (error) {
    if (transactionStarted) await safeRollback(connection);
    throw error;
  } finally {
    if (locked) await safeReleaseLock(connection);
    if (sourceTransactionStarted) await safeRollback(sourceConnection);
    await safeEnd(sourceConnection);
    await safeEnd(connection);
  }
}

async function loadPreviewPlan(connection, previewId, actorUserId) {
  const rows = await queryRows(
    connection,
    `SELECT audit_id, actor_user_id, metadata_json
       FROM admin_audit_log
      WHERE action_type = 'preview_business_rollback'
        AND status = 'success' AND target_type = 'business_rollback' AND target_id = ?
      ORDER BY audit_id DESC
      LIMIT 1
      FOR UPDATE`,
    [previewId],
  );
  const plan = parseMetadata(rows[0]?.metadata_json);
  if (!plan || String(rows[0]?.actor_user_id) !== String(actorUserId) || String(plan.actorUserId) !== String(actorUserId)) {
    throw new BusinessRollbackError('回退预览不存在或不属于当前账号', 'ROLLBACK_PREVIEW_NOT_FOUND', 404);
  }
  return plan;
}

async function priorSuccess(connection, previewId, actorUserId) {
  const rows = await queryRows(
    connection,
    `SELECT audit_id, actor_user_id, metadata_json
       FROM admin_audit_log
      WHERE action_type = 'rollback_business_data'
        AND status = 'success' AND target_type = 'business_rollback' AND target_id = ?
      ORDER BY audit_id DESC
      LIMIT 1`,
    [previewId],
  );
  if (!rows[0] || String(rows[0].actor_user_id) !== String(actorUserId)) return null;
  const result = parseMetadata(rows[0].metadata_json)?.result;
  return result ? { ...result, auditId: rows[0].audit_id } : null;
}

function rollbackJoinParts(context, config) {
  const live = `${quoteIdentifier(context.liveDatabase)}.${quoteIdentifier(config.table)}`;
  const stage = quoteIdentifier(context.stageTables.get(config.table));
  const columns = restorableColumns(context.liveMetadata, config.table);
  const keys = tableKey(context.liveMetadata, config.table);
  const compareColumns = columns.filter((column) => !keys.includes(column));
  return {
    live,
    stage,
    columns,
    keys,
    firstKey: quoteIdentifier(keys[0]),
    join: keys.map((key) => exactColumnEquality(context.liveMetadata, config.table, key, 'l', 's')).join(' AND '),
    changed: compareColumns.length
      ? compareColumns.map((column) => `NOT ${exactColumnEquality(context.liveMetadata, config.table, column, 'l', 's')}`).join(' OR ')
      : 'FALSE',
    assignments: compareColumns.map((column) => `l.${quoteIdentifier(column)} = s.${quoteIdentifier(column)}`).join(', '),
  };
}

async function insertMissingRows(connection, context, config) {
  const parts = rollbackJoinParts(context, config);
  const [result] = await connection.execute(
    `INSERT INTO ${parts.live} (${parts.columns.map(quoteIdentifier).join(', ')})
     SELECT ${parts.columns.map((column) => `s.${quoteIdentifier(column)}`).join(', ')}
       FROM ${parts.stage} s
       LEFT JOIN ${parts.live} l ON ${parts.join} AND ${tablePredicate(config, 'l')}
      WHERE l.${parts.firstKey} IS NULL`,
  );
  return Number(result?.affectedRows || 0);
}

async function updateModifiedRows(connection, context, config) {
  const parts = rollbackJoinParts(context, config);
  if (!parts.assignments) return 0;
  const [result] = await connection.execute(
    `UPDATE ${parts.live} l
       INNER JOIN ${parts.stage} s ON ${parts.join}
        SET ${parts.assignments}
      WHERE ${tablePredicate(config, 'l')} AND (${parts.changed})`,
  );
  return Number(result?.affectedRows || 0);
}

async function deleteAddedRows(connection, context, config) {
  const parts = rollbackJoinParts(context, config);
  const [result] = await connection.execute(
    `DELETE l FROM ${parts.live} l
      LEFT JOIN ${parts.stage} s ON ${parts.join}
     WHERE ${tablePredicate(config, 'l')} AND s.${parts.firstKey} IS NULL`,
  );
  return Number(result?.affectedRows || 0);
}

async function applyRollback(connection, context) {
  // 先移除当前库独有行，释放 AUTO_INCREMENT 重导后仍占用的自然唯一键；
  // TABLES 是子表优先，随后 INSERT_ORDER 再按父表优先补回，级联缺失由最终精确校验兜底。
  for (const config of TABLES) {
    await deleteAddedRows(connection, context, config);
  }
  for (const table of INSERT_ORDER) {
    await insertMissingRows(connection, context, tableConfig(table));
  }
  for (const config of TABLES) {
    await updateModifiedRows(connection, context, config);
  }
}

async function verifyAppliedRollback(connection, context, externalOpeningFingerprint) {
  for (const config of TABLES) {
    const difference = await tableDifference(connection, context, config);
    if (difference.total !== 0 || difference.liveFingerprint !== difference.sourceFingerprint) {
      throw new BusinessRollbackError(`回退后校验未通过：${config.label}`, 'ROLLBACK_POST_VERIFY_FAILED', 500);
    }
  }
  const afterExternal = await openingExternalFingerprint(connection, context);
  if (afterExternal !== externalOpeningFingerprint) {
    throw new BusinessRollbackError('外部积分开户数据发生变化，事务已回滚', 'ROLLBACK_COMPUTE_SLICE_CHANGED', 500);
  }
}

export async function executeAdminDataRollback({
  actorUserId,
  previewId,
  password,
  confirmation,
  now = Date.now(),
  env = process.env,
  connectionFactory = createRollbackTargetConnection,
  sourceConnectionFactory = createRollbackSourceConnection,
  passwordVerifier = verifyPassword,
  correctionSuperseder = supersedeCorrectionsForDatasets,
} = {}) {
  if (!/^[0-9a-f-]{36}$/i.test(String(previewId || ''))) {
    throw new BusinessRollbackError('回退预览标识无效', 'ROLLBACK_PREVIEW_INVALID', 400);
  }
  const connection = await connectionFactory();
  let sourceConnection;
  let locked = false;
  let transactionStarted = false;
  let sourceTransactionStarted = false;
  let failureMetadata = { previewId: String(previewId || '') };
  try {
    await configureRollbackSession(connection);
    locked = await acquireBusinessWriteLock(connection, 0);
    if (!locked) throw new BusinessWriteLockError();
    await beginSerializableTargetTransaction(connection);
    transactionStarted = true;
    const actor = await lockAndRequireRollbackPermission(connection, actorUserId);
    if (!await passwordVerifier(String(password || ''), actor.password_hash)) {
      throw new BusinessRollbackError('当前密码不正确', 'INVALID_CURRENT_PASSWORD', 400);
    }
    const completed = await priorSuccess(connection, previewId, actorUserId);
    if (completed) {
      await connection.commit();
      transactionStarted = false;
      return { ...completed, alreadyApplied: true };
    }
    const plan = await loadPreviewPlan(connection, previewId, actorUserId);
    failureMetadata = { ...failureMetadata, sourceId: plan.sourceId, rollbackMonth: plan.rollbackMonth };
    if (Date.parse(plan.expiresAt) <= Number(now)) {
      throw new BusinessRollbackError('回退预览已过期，请重新预览', 'ROLLBACK_PREVIEW_EXPIRED');
    }
    if (String(confirmation || '') !== plan.confirmation) {
      throw new BusinessRollbackError(`确认短语必须完整输入“${plan.confirmation}”`, 'ROLLBACK_CONFIRMATION_MISMATCH', 400);
    }
    const sourceConfig = rollbackSourceConfigFromEnv(env);
    if (!sourceConfig) throw new BusinessRollbackError('尚未接入上月月末备份恢复源', 'ROLLBACK_SOURCE_NOT_CONFIGURED');
    sourceConnection = await sourceConnectionFactory(sourceConfig);
    await configureRollbackSession(sourceConnection);
    await beginReadOnlySourceSnapshot(sourceConnection);
    sourceTransactionStarted = true;
    const context = await buildDualRollbackContext(connection, sourceConnection, { sourceConfig, now });
    const currentPreview = await buildPreview(connection, sourceConnection, context);
    if (plan.version !== 2
      || context.manifest.sourceId !== plan.sourceId
      || context.currentMonth !== plan.currentMonth
      || context.rollbackMonth !== plan.rollbackMonth
      || context.cutoffExclusive !== plan.cutoffExclusive
      || context.manifest.backupSha256 !== plan.backupSha256
      || context.schemaSignature !== plan.schemaSignature
      || currentPreview.stateDigest !== plan.stateDigest) {
      throw new BusinessRollbackError('恢复源或当前业务数据已变化，请重新预览', 'ROLLBACK_PREVIEW_STALE');
    }
    if (currentPreview.summary.total === 0) {
      throw new BusinessRollbackError('当前业务数据已经与恢复点一致，无需回退', 'ROLLBACK_NO_CHANGES');
    }

    await applyRollback(connection, context);
    await verifyAppliedRollback(connection, context, currentPreview.externalOpeningFingerprint);
    const result = {
      ok: true,
      previewId,
      sourceId: context.manifest.sourceId,
      currentMonth: context.currentMonth,
      rollbackMonth: context.rollbackMonth,
      cutoffLabel: context.cutoffLabel,
      summary: currentPreview.summary,
      tables: currentPreview.tables,
    };
    const auditId = await recordAdminAudit(connection, {
      actorUserId,
      actionType: 'rollback_business_data',
      status: 'success',
      targetType: 'business_rollback',
      targetId: previewId,
      metadata: { ...failureMetadata, result },
    });
    result.auditId = auditId;
    result.dailyCorrectionSupersession = await correctionSuperseder(connection, {
      datasets: rollbackAffectedDailyDatasets(currentPreview.tables),
      source: 'disaster_recovery',
      actorUserId,
      auditId,
    });
    await connection.commit();
    transactionStarted = false;
    return result;
  } catch (error) {
    if (transactionStarted) await safeRollback(connection);
    try {
      await recordAdminAudit(connection, {
        actorUserId,
        actionType: 'rollback_business_data',
        status: 'failed',
        targetType: 'business_rollback',
        targetId: String(previewId || '').slice(0, 128) || null,
        metadata: failureMetadata,
        errorSummary: error.message,
      });
    } catch { /* failure audit is best effort */ }
    throw error;
  } finally {
    if (locked) await safeReleaseLock(connection);
    if (sourceTransactionStarted) await safeRollback(sourceConnection);
    await safeEnd(sourceConnection);
    await safeEnd(connection);
  }
}

function requireRollbackPermission(req, res) {
  if (req.user?.permissions?.canClearData === true) return true;
  sendJson(res, 403, { error: '当前账号无此操作权限', code: 'FORBIDDEN' });
  return false;
}

function sendRollbackError(res, error) {
  sendJson(res, error.statusCode || 500, {
    error: error.message || '业务数据回退失败',
    code: error.code || 'BUSINESS_ROLLBACK_FAILED',
  });
}

export async function handleAdminDataRollbackStatusRequest(req, res) {
  if (!requireRollbackPermission(req, res)) return;
  sendJson(res, 200, await getAdminDataRollbackStatus());
}

/*
 * 业务数据回退尚未迁移到 Postgres：恢复源仍是打包的 MySQL 快照，本模块的 SQL
 * （<=>/BINARY、CREATE TEMPORARY TABLE ... LIKE、跨库 db.table 限定、
 * INFORMATION_SCHEMA 的 ENGINE/COLUMN_TYPE/REFERENCED_TABLE_NAME 读取等）仍是 MySQL 方言。
 * 其中反向外键安全校验按“数据库名”传参，PG 需要的是 schema 名——机械改写会让它什么都匹配不到，
 * 把安全闸门变成静默的空操作。因此在迁移完成前显式拒绝写入路径，宁可响亮失败。
 */
function rejectRollbackOnPostgres(res) {
  if (!isPostgres()) return false;
  sendJson(res, 501, {
    code: 'ROLLBACK_NOT_SUPPORTED_ON_POSTGRES',
    error: '业务数据回退尚未适配 Postgres（恢复源仍为 MySQL 快照），已暂停该功能以避免误恢复。',
  });
  return true;
}

export async function handleAdminDataRollbackPreviewRequest(req, res) {
  if (!requireRollbackPermission(req, res)) return;
  if (rejectRollbackOnPostgres(res)) return;
  try {
    sendJson(res, 200, await previewAdminDataRollback({ actorUserId: req.user.id }));
  } catch (error) {
    if (!res.headersSent) sendRollbackError(res, error);
  }
}

export async function handleAdminDataRollbackExecuteRequest(req, res) {
  if (!requireRollbackPermission(req, res)) return;
  if (rejectRollbackOnPostgres(res)) return;
  try {
    const body = await readJsonBody(req, 64 * 1024);
    sendJson(res, 200, await executeAdminDataRollback({
      actorUserId: req.user.id,
      previewId: body?.previewId,
      password: body?.password,
      confirmation: body?.confirmation,
    }));
  } catch (error) {
    if (!res.headersSent) sendRollbackError(res, error);
  }
}
