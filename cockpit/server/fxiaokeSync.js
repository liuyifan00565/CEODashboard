// 更新时间: 2026-08-03 CST
// 更新内容: 修正 toTimestamp 的时区口径。注释一直写的是北京时区，实现却按 UTC 落库，
//          crm_created_at / crm_modified_at 整体早 8 小时，销售管道页展示的日期会跨天错位。
// 更新时间: 2026-07-23 15:40:00 CST
// 更新内容: 新增纷享销客 CRM 落库逻辑：对象字段结构与记录写入 crm_* 表，按 (对象, 记录ID) 幂等更新。

import { describeObject, queryObjectRecords } from './fxiaokeApi.js';

const ERROR_MESSAGE_MAX_LENGTH = 300;
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

function safeSyncErrorMessage(error, session) {
  let message = String(error?.message ?? 'CRM object sync failed.').replace(/\s+/g, ' ').trim();
  if (/\b(?:payload|rawRecords?)\b|"_id"\s*:|(?:\{|\[)/i.test(message)) {
    return 'CRM object sync failed.';
  }
  const sensitiveValues = [
    ...Object.values(session?.config ?? {}),
    ...Object.values(session?.base ?? {}),
  ]
    .filter((value) => typeof value === 'string' && value.length >= 3)
    .sort((a, b) => b.length - a.length);
  for (const sensitiveValue of sensitiveValues) {
    message = message.split(sensitiveValue).join('[REDACTED]');
  }
  message = message.replace(
    /\b(appSecret|permanentCode|corpAccessToken|authorization|secret|token)\b\s*[:=]\s*[^\s,;]+/gi,
    '$1=[REDACTED]',
  );
  return message.slice(0, ERROR_MESSAGE_MAX_LENGTH) || 'CRM object sync failed.';
}

function summarizedRunError(results) {
  const message = results
    .filter((item) => item.error)
    .map((item) => `${item.apiName}: ${item.error}`)
    .join('; ');
  return message ? message.slice(0, ERROR_MESSAGE_MAX_LENGTH) : null;
}

/** 默认同步对象。仅列已确认存在且当前有查询权限的对象。 */
export const DEFAULT_CRM_OBJECTS = Object.freeze([
  'AccountObj',            // 客户
  'LeadsObj',              // 线索
  'NewOpportunityObj',     // 商机
  'NewOpportunityLinesObj',// 商机明细
  'SaleContractObj',       // 销售合同
  'SaleContractLineObj',   // 销售合同明细
  'SalesOrderObj',         // 销售订单
  'SalesOrderProductObj',  // 订单产品
  'PaymentObj',            // 回款
  'OrderPaymentObj',       // 回款明细
  'PaymentPlanObj',        // 回款计划
  'RefundObj',             // 退款
  'InvoiceApplicationObj', // 开票申请
  'InvoiceApplicationLinesObj', // 开票申请明细
  'GoalValueObj',          // 目标值
  'ProductObj',            // 产品
  'ContactObj',            // 联系人
  'DepartmentObj',         // 部门
  'PersonnelObj',          // 人员
  'ProjectObj',            // 交付项目
  'ProjectStageObj',       // 交付阶段
  'ProjectTaskObj',        // 交付任务
  'CasesObj',              // 工单
]);

/** CRM 时间字段是毫秒时间戳，转成库内 TIMESTAMP 字符串（北京时区口径与其它同步一致）。 */
function toTimestamp(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return new Date(numeric + BEIJING_OFFSET_MS).toISOString().slice(0, 19).replace('T', ' ');
}

function textValue(value) {
  if (value == null) return null;
  const text = String(value);
  return text === '' ? null : text;
}

async function upsertSchema(connection, apiName, fields) {
  let count = 0;
  for (const [fieldApiName, field] of Object.entries(fields)) {
    await connection.execute(`
      INSERT INTO crm_object_schema
        (object_api_name, field_api_name, label, field_type, is_custom, options, captured_at)
      VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT (object_api_name, field_api_name) DO UPDATE SET
        label = EXCLUDED.label,
        field_type = EXCLUDED.field_type,
        is_custom = EXCLUDED.is_custom,
        options = EXCLUDED.options,
        captured_at = CURRENT_TIMESTAMP
    `, [
      apiName,
      fieldApiName,
      textValue(field?.label),
      textValue(field?.type),
      fieldApiName.endsWith('__c'),
      field?.options ? JSON.stringify(field.options) : null,
    ]);
    count += 1;
  }
  return count;
}

async function upsertRecords(connection, apiName, records) {
  let count = 0;
  for (const record of records) {
    const recordId = textValue(record?._id);
    if (!recordId) continue;

    await connection.execute(`
      INSERT INTO crm_object_record
        (object_api_name, record_id, name, owner_id, owner_name, own_department_id,
         life_status, is_deleted, crm_created_at, crm_modified_at, payload, synced_at, source_absent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, NULL)
      ON CONFLICT (object_api_name, record_id) DO UPDATE SET
        name = EXCLUDED.name,
        owner_id = EXCLUDED.owner_id,
        owner_name = EXCLUDED.owner_name,
        own_department_id = EXCLUDED.own_department_id,
        life_status = EXCLUDED.life_status,
        is_deleted = EXCLUDED.is_deleted,
        crm_created_at = EXCLUDED.crm_created_at,
        crm_modified_at = EXCLUDED.crm_modified_at,
        payload = EXCLUDED.payload,
        synced_at = CURRENT_TIMESTAMP,
        source_absent_at = NULL
    `, [
      apiName,
      recordId,
      textValue(record?.name),
      textValue(Array.isArray(record?.owner) ? record.owner[0] : record?.owner),
      textValue(Array.isArray(record?.owner__r) ? record.owner__r[0] : record?.owner__r),
      textValue(Array.isArray(record?.data_own_department) ? record.data_own_department[0] : record?.data_own_department),
      textValue(record?.life_status),
      Boolean(record?.is_deleted),
      toTimestamp(record?.create_time),
      toTimestamp(record?.last_modified_time),
      JSON.stringify(record),
    ]);
    count += 1;
  }
  return count;
}

async function markSourceAbsentRecords(connection, apiName, records) {
  const recordIds = records.map((record) => textValue(record?._id)).filter(Boolean);
  const exclusion = recordIds.length
    ? `AND record_id NOT IN (${recordIds.map(() => '?').join(', ')})`
    : '';
  const result = await connection.execute(`
    UPDATE crm_object_record
    SET source_absent_at = CURRENT_TIMESTAMP
    WHERE object_api_name = ?
      AND source_absent_at IS NULL
      ${exclusion}
  `, [apiName, ...recordIds]);
  return Number(result?.[0]?.affectedRows ?? 0);
}

/**
 * 同步一批 CRM 对象到本地库。
 * 单个对象失败不中断整体，失败原因随结果返回，便于识别未授权接口。
 */
export async function syncFxiaokeObjects(
  connection,
  session,
  objects = DEFAULT_CRM_OBJECTS,
  { runId: suppliedRunId = null, onProgress = async () => {} } = {},
) {
  let runId = suppliedRunId;
  const ownsRun = suppliedRunId == null;
  if (runId == null) {
    const runRows = await connection.execute(
      'INSERT INTO crm_sync_run (status) VALUES (?) RETURNING run_id',
      ['running'],
    );
    runId = runRows?.[0]?.[0]?.run_id ?? null;
  }

  const results = [];
  const totalObjectCount = objects.length;
  let completedObjectCount = 0;
  let failedObjectCount = 0;
  let recordCount = 0;

  for (const apiName of objects) {
    const result = { apiName, fields: 0, records: 0, sourceAbsent: 0, error: null };
    try {
      result.fields = await upsertSchema(connection, apiName, await describeObject(session, apiName));
      const { records } = await queryObjectRecords(session, apiName);
      result.records = await upsertRecords(connection, apiName, records);
      result.sourceAbsent = await markSourceAbsentRecords(connection, apiName, records);
      recordCount += result.records;
    } catch (error) {
      result.error = safeSyncErrorMessage(error, session);
      failedObjectCount += 1;
    }
    results.push(result);
    completedObjectCount += 1;

    const snapshot = {
      runId,
      totalObjectCount,
      completedObjectCount,
      failedObjectCount,
      currentObject: apiName,
      recordCount,
    };

    if (runId != null) {
      await connection.execute(`
        UPDATE crm_sync_run
        SET total_object_count = ?, completed_object_count = ?, failed_object_count = ?,
            current_object = ?, record_count = ?
        WHERE run_id = ?
      `, [
        totalObjectCount,
        completedObjectCount,
        failedObjectCount,
        apiName,
        recordCount,
        runId,
      ]);
    }
    await onProgress(snapshot);
  }

  const status = failedObjectCount ? 'partial' : 'success';
  if (ownsRun && runId != null) {
    await connection.execute(`
      UPDATE crm_sync_run
      SET finished_at = CURRENT_TIMESTAMP, status = ?, object_count = ?, record_count = ?, error_message = ?,
          total_object_count = ?, completed_object_count = ?, failed_object_count = ?, current_object = NULL
      WHERE run_id = ?
    `, [
      status,
      results.length,
      recordCount,
      failedObjectCount ? summarizedRunError(results) : null,
      totalObjectCount,
      completedObjectCount,
      failedObjectCount,
      runId,
    ]);
  }

  await onProgress({
    runId,
    totalObjectCount,
    completedObjectCount,
    failedObjectCount,
    currentObject: null,
    recordCount,
    status,
  });

  return { runId, status, recordCount, results };
}
