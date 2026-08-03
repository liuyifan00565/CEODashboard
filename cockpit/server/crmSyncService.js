import { createDbConnection } from './db.js';
import {
  createFxiaokeSession,
  fxiaokeConfigFromEnv,
} from './fxiaokeApi.js';
import { mapCrmDashboardSources } from './fxiaokeDashboardMapping.js';
import { DEFAULT_CRM_OBJECTS, syncFxiaokeObjects } from './fxiaokeSync.js';

/** After a restart, keep a persisted running row protected for 30 minutes before treating it as orphaned. */
export const CRM_SYNC_ORPHAN_TIMEOUT_MS = 30 * 60 * 1000;
const ERROR_MESSAGE_MAX_LENGTH = 300;
const PERSISTED_STATUSES = new Set([
  'idle',
  'running',
  'success',
  'partial',
  'failed',
  'interrupted',
]);

const CONFIG_KEYS = Object.freeze({
  appId: 'FXIAOKE_APP_ID',
  appSecret: 'FXIAOKE_APP_SECRET',
  permanentCode: 'FXIAOKE_PERMANENT_CODE',
  currentOpenUserId: 'FXIAOKE_USER_ID',
});

function createServiceError(code, message, statusCode, extra = {}) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  Object.assign(error, extra);
  return error;
}

function conflictError() {
  return createServiceError(
    'CRM_SYNC_CONFLICT',
    'A CRM sync is already running.',
    409,
  );
}

function validateConfig(config) {
  const missingKeys = Object.entries(CONFIG_KEYS)
    .filter(([property]) => !config?.[property])
    .map(([, environmentKey]) => environmentKey);
  if (missingKeys.length) {
    throw createServiceError(
      'CRM_SYNC_NOT_CONFIGURED',
      `Missing CRM configuration: ${missingKeys.join(', ')}`,
      503,
      { missingKeys },
    );
  }
  return config;
}

function resolveDependencies(dependencies = {}) {
  const mapDashboardSources = dependencies.mapDashboardSources
    ?? (dependencies.mapRevenue
      ? async (connection) => ({ revenue: await dependencies.mapRevenue(connection), targets: null })
      : mapCrmDashboardSources);
  return {
    createConnection: dependencies.createConnection ?? createDbConnection,
    createSession: dependencies.createSession ?? createFxiaokeSession,
    syncObjects: dependencies.syncObjects ?? syncFxiaokeObjects,
    mapDashboardSources,
    getConfig: dependencies.getConfig ?? fxiaokeConfigFromEnv,
    now: dependencies.now ?? (() => new Date()),
  };
}

function firstRows(result) {
  return Array.isArray(result?.[0]) ? result[0] : [];
}

function affectedRows(result) {
  return Number(result?.[0]?.affectedRows ?? 0);
}

function jsonValue(value) {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function collectSensitiveValues(...sources) {
  const values = new Set();
  const visit = (value) => {
    if (typeof value === 'string') {
      if (value.length >= 3) values.add(value);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (value && typeof value === 'object') Object.values(value).forEach(visit);
  };
  sources.forEach(visit);
  return [...values].sort((a, b) => b.length - a.length);
}

function sanitizeErrorMessage(message, sensitiveValues = [], fallback = 'CRM sync failed.') {
  let text = String(message ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return fallback;
  if (/\b(?:payload|rawRecords?)\b|"_id"\s*:|(?:\{|\[)/i.test(text)) return fallback;

  for (const sensitiveValue of sensitiveValues) {
    text = text.split(sensitiveValue).join('[REDACTED]');
  }
  text = text.replace(
    /\b(appSecret|permanentCode|corpAccessToken|authorization|secret|token)\b\s*[:=]\s*[^\s,;]+/gi,
    '$1=[REDACTED]',
  );
  return text.slice(0, ERROR_MESSAGE_MAX_LENGTH) || fallback;
}

function normalizedIdentifier(value) {
  if (value == null) return null;
  const numeric = Number(value);
  return Number.isSafeInteger(numeric) ? numeric : String(value);
}

function normalizedTimestamp(value) {
  if (value == null) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function normalizedCount(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : 0;
}

function normalizeRevenue(result) {
  if (result == null) return null;
  const skipped = result.skippedCount ?? result.skipped ?? 0;
  const unmapped = result.unmappedDepartmentCount ?? result.unmappedDepartments ?? 0;
  return {
    insertedCount: normalizedCount(result.insertedCount ?? result.mapped),
    skippedCount: normalizedCount(Array.isArray(skipped) ? skipped.length : skipped),
    unmappedDepartmentCount: normalizedCount(Array.isArray(unmapped) ? unmapped.length : unmapped),
  };
}

function normalizeTargets(result) {
  if (result == null) return null;
  const skipped = result.skippedCount ?? result.skipped ?? 0;
  return {
    insertedCount: normalizedCount(result.insertedCount ?? result.mapped),
    skippedCount: normalizedCount(Array.isArray(skipped) ? skipped.length : skipped),
    sourceRecordCount: normalizedCount(result.sourceRecordCount),
    goalRuleConfigured: Boolean(result.goalRuleId),
  };
}

function summarizeObjects(results, sensitiveValues = []) {
  if (!Array.isArray(results)) return [];
  return results.map((item) => ({
    apiName: String(item?.apiName ?? ''),
    fields: normalizedCount(item?.fields),
    records: normalizedCount(item?.records),
    sourceAbsent: normalizedCount(item?.sourceAbsent),
    error: item?.error == null
      ? null
      : sanitizeErrorMessage(item.error, sensitiveValues, 'CRM object sync failed.'),
  }));
}

function idleStatus() {
  return {
    runId: null,
    status: 'idle',
    startedAt: null,
    finishedAt: null,
    actorUserId: null,
    totalObjectCount: 0,
    completedObjectCount: 0,
    failedObjectCount: 0,
    currentObject: null,
    recordCount: 0,
    errorMessage: null,
    revenue: null,
    targets: null,
  };
}

function normalizePersistedStatus(row, sensitiveValues = []) {
  if (!row) return idleStatus();
  const result = jsonValue(row.result);
  const persistedStatus = String(row.status ?? '');
  return {
    runId: normalizedIdentifier(row.run_id),
    status: PERSISTED_STATUSES.has(persistedStatus) ? persistedStatus : 'failed',
    startedAt: normalizedTimestamp(row.started_at),
    finishedAt: normalizedTimestamp(row.finished_at),
    actorUserId: normalizedIdentifier(row.actor_user_id),
    totalObjectCount: normalizedCount(row.total_object_count),
    completedObjectCount: normalizedCount(row.completed_object_count),
    failedObjectCount: normalizedCount(row.failed_object_count),
    currentObject: row.current_object == null ? null : String(row.current_object),
    recordCount: normalizedCount(row.record_count),
    errorMessage: row.error_message == null
      ? null
      : sanitizeErrorMessage(row.error_message, sensitiveValues),
    revenue: normalizeRevenue(result?.revenue),
    targets: normalizeTargets(result?.targets),
  };
}

function copyStatus(status) {
  return {
    ...status,
    revenue: status.revenue ? { ...status.revenue } : null,
    targets: status.targets ? { ...status.targets } : null,
  };
}

function isRecentRunningRow(row) {
  return row?.is_recent === true
    || row?.is_recent === 1
    || String(row?.is_recent).toLowerCase() === 'true';
}

async function withRunLock(connection, operation) {
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    await connection.execute('LOCK TABLE crm_sync_run IN EXCLUSIVE MODE');
    const result = await operation();
    await connection.commit();
    transactionStarted = false;
    return result;
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch {
        // Preserve the original run-state error.
      }
    }
    throw error;
  }
}

async function repairStaleRunningRows(connection) {
  const runningResult = await connection.execute(`
    SELECT run_id, started_at, status,
           started_at > CURRENT_TIMESTAMP - (? * INTERVAL '1 millisecond') AS is_recent
    FROM crm_sync_run
    WHERE status = 'running'
    ORDER BY started_at DESC, run_id DESC
    FOR UPDATE
  `, [CRM_SYNC_ORPHAN_TIMEOUT_MS]);
  const runningRows = firstRows(runningResult);

  const hasRecentRun = runningRows.some(isRecentRunningRow);
  if (!hasRecentRun && runningRows.length) {
    const interruptedResult = await connection.execute(`
      UPDATE crm_sync_run
      SET finished_at = CURRENT_TIMESTAMP, status = 'interrupted',
          current_object = NULL, error_message = 'Interrupted after service restart timeout.'
      WHERE status = 'running'
    `);
    if (affectedRows(interruptedResult) !== runningRows.length) throw conflictError();
  }

  return { hasRecentRun };
}

async function reserveRun(connection, { actorUserId, objects }) {
  return withRunLock(connection, async () => {
    const { hasRecentRun } = await repairStaleRunningRows(connection);
    if (hasRecentRun) throw conflictError();
    const insertResult = await connection.execute(`
      INSERT INTO crm_sync_run
        (actor_user_id, started_at, status, total_object_count,
         completed_object_count, failed_object_count, current_object,
         record_count, error_message, result)
      VALUES (?, CURRENT_TIMESTAMP, 'running', ?, ?, ?, NULL, ?, NULL, NULL)
      RETURNING run_id, started_at, status, actor_user_id, total_object_count,
                completed_object_count, failed_object_count, current_object,
                record_count, error_message, finished_at, result
    `, [actorUserId ?? null, objects.length, 0, 0, 0]);
    const row = firstRows(insertResult)[0];
    if (!row?.run_id) throw new Error('CRM sync run creation did not return a run ID.');

    return normalizePersistedStatus(row);
  });
}

async function finalizeRun(connection, status, objectSummary) {
  const summary = {
    objects: objectSummary,
    revenue: status.revenue,
    targets: status.targets,
  };
  await connection.execute(`
    UPDATE crm_sync_run
    SET status = ?, finished_at = ?, error_message = ?, result = ?,
        object_count = ?, total_object_count = ?, completed_object_count = ?,
        failed_object_count = ?, current_object = NULL, record_count = ?
    WHERE run_id = ?
  `, [
    status.status,
    status.finishedAt,
    status.errorMessage,
    JSON.stringify(summary),
    objectSummary.length,
    status.totalObjectCount,
    status.completedObjectCount,
    status.failedObjectCount,
    status.recordCount,
    status.runId,
  ]);
}

function progressStatus(base, progress) {
  return {
    ...base,
    status: 'running',
    finishedAt: null,
    totalObjectCount: normalizedCount(progress?.totalObjectCount ?? base.totalObjectCount),
    completedObjectCount: normalizedCount(progress?.completedObjectCount),
    failedObjectCount: normalizedCount(progress?.failedObjectCount),
    currentObject: progress?.currentObject == null ? null : String(progress.currentObject),
    recordCount: normalizedCount(progress?.recordCount),
    errorMessage: null,
    revenue: null,
    targets: null,
  };
}

/**
 * Execute one complete CRM sync and wait for its terminal result.
 * Browser callers use createCrmSyncService(); the CLI may override objects and mapping here.
 */
export async function executeCrmSync(options = {}, dependencies = {}) {
  const deps = resolveDependencies(dependencies);
  const objects = options.objects ?? DEFAULT_CRM_OBJECTS;
  const skipMapping = options.skipMapping === true;
  const config = validateConfig(options.config ?? deps.getConfig());
  let connection = null;
  let session = null;
  let runStatus = options.initialStatus ? copyStatus(options.initialStatus) : null;
  let latestStatus = runStatus;
  let objectSummary = [];

  try {
    connection = await deps.createConnection();
    if (!runStatus) {
      runStatus = await reserveRun(connection, {
        actorUserId: options.actorUserId ?? null,
        objects,
      });
      latestStatus = runStatus;
    }

    session = await deps.createSession(config);
    const syncResult = await deps.syncObjects(connection, session, objects, {
      runId: runStatus.runId,
      onProgress: async (progress) => {
        latestStatus = progressStatus(runStatus, progress);
        await options.onProgress?.(copyStatus(latestStatus));
      },
    });
    const sensitiveValues = collectSensitiveValues(config, session);
    objectSummary = summarizeObjects(syncResult?.results, sensitiveValues);
    const inferredFailedCount = objectSummary.filter((item) => item.error).length;
    const completedObjectCount = latestStatus?.completedObjectCount || objectSummary.length;
    const failedObjectCount = latestStatus?.failedObjectCount || inferredFailedCount;
    const mappedSources = skipMapping || syncResult?.status === 'partial'
      ? { revenue: null, targets: null }
      : await deps.mapDashboardSources(connection, {
        targetGoalRuleId: config.targetGoalRuleId || null,
      });
    const revenue = normalizeRevenue(mappedSources.revenue);
    const targets = normalizeTargets(mappedSources.targets);
    const finishedAt = deps.now().toISOString();
    const targetSourceUnavailable = targets != null && targets.insertedCount === 0;
    const status = syncResult?.status === 'partial' || targetSourceUnavailable ? 'partial' : 'success';
    const objectErrorMessage = objectSummary
      .filter((item) => item.error)
      .map((item) => `${item.apiName}: ${item.error}`)
      .join('; ');
    const terminalStatus = {
      ...runStatus,
      status,
      finishedAt,
      totalObjectCount: objects.length,
      completedObjectCount,
      failedObjectCount,
      currentObject: null,
      recordCount: normalizedCount(syncResult?.recordCount ?? latestStatus?.recordCount),
      errorMessage: objectErrorMessage
        ? sanitizeErrorMessage(objectErrorMessage, sensitiveValues)
        : targetSourceUnavailable
          ? 'CRM 未返回 2026 年 8 月起可映射的部门目标；回款已刷新，目标保持为空。'
          : null,
      revenue,
      targets,
    };

    await finalizeRun(connection, terminalStatus, objectSummary);
    await options.onProgress?.(copyStatus(terminalStatus));
    return { ...copyStatus(terminalStatus), results: objectSummary };
  } catch (error) {
    if (error?.code === 'CRM_SYNC_CONFLICT' || error?.code === 'CRM_SYNC_NOT_CONFIGURED') throw error;

    const failedStatus = {
      ...(runStatus ?? idleStatus()),
      status: 'failed',
      finishedAt: deps.now().toISOString(),
      totalObjectCount: objects.length,
      completedObjectCount: latestStatus?.completedObjectCount ?? 0,
      failedObjectCount: latestStatus?.failedObjectCount ?? 0,
      currentObject: null,
      recordCount: latestStatus?.recordCount ?? 0,
      errorMessage: sanitizeErrorMessage(
        error?.message,
        collectSensitiveValues(config, session),
      ),
      revenue: null,
      targets: null,
    };
    if (connection && failedStatus.runId != null) {
      try {
        await finalizeRun(connection, failedStatus, objectSummary);
      } catch {
        // The original sync error is the useful result; a later orphan timeout can repair the row.
      }
    }
    await options.onProgress?.(copyStatus(failedStatus));
    return { ...copyStatus(failedStatus), results: objectSummary };
  } finally {
    if (connection) await connection.end();
  }
}

export function createCrmSyncService(dependencies = {}) {
  const deps = resolveDependencies(dependencies);
  let starting = false;
  let activeTask = null;
  let activeStatus = null;

  return {
    async start({ actorUserId } = {}) {
      if (starting || activeTask) throw conflictError();
      starting = true;

      try {
        const config = validateConfig(deps.getConfig());
        const controlConnection = await deps.createConnection();
        let runningStatus;
        try {
          runningStatus = await reserveRun(controlConnection, {
            actorUserId: actorUserId ?? null,
            objects: DEFAULT_CRM_OBJECTS,
          });
        } finally {
          await controlConnection.end();
        }

        activeStatus = runningStatus;
        const task = executeCrmSync({
          actorUserId: actorUserId ?? null,
          objects: DEFAULT_CRM_OBJECTS,
          // CRM is the authoritative dashboard source from the configured cutover.
          skipMapping: false,
          config,
          initialStatus: runningStatus,
          onProgress: async (status) => {
            if (activeTask === task) activeStatus = status;
          },
        }, deps);
        activeTask = task;

        void task.then(
          () => {
            if (activeTask === task) {
              activeTask = null;
              activeStatus = null;
            }
          },
          () => {
            if (activeTask === task) {
              activeTask = null;
              activeStatus = null;
            }
          },
        );

        return copyStatus(runningStatus);
      } finally {
        starting = false;
      }
    },

    async getStatus() {
      if (activeTask && activeStatus) return copyStatus(activeStatus);

      const connection = await deps.createConnection();
      try {
        return await withRunLock(connection, async () => {
          await repairStaleRunningRows(connection);
          const result = await connection.execute(`
            SELECT run_id, started_at, finished_at, status, actor_user_id,
                   total_object_count, completed_object_count, failed_object_count,
                   current_object, record_count, error_message, result
            FROM crm_sync_run
            ORDER BY started_at DESC, run_id DESC
            LIMIT 1
          `);
          return normalizePersistedStatus(
            firstRows(result)[0],
            collectSensitiveValues(deps.getConfig()),
          );
        });
      } finally {
        await connection.end();
      }
    },
  };
}

export const crmSyncService = createCrmSyncService();
