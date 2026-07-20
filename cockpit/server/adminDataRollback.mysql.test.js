import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import mysql from 'mysql2/promise';

import {
  BUSINESS_ROLLBACK_TABLES,
  executeAdminDataRollback,
  previewAdminDataRollback,
  rollbackSourceConfigFromEnv,
} from './adminDataRollback.js';

const enabled = process.env.ROLLBACK_INTEGRATION_TEST === '1';

function integrationTargetConfig() {
  const config = {
    host: process.env.ROLLBACK_IT_DB_HOST,
    port: Number(process.env.ROLLBACK_IT_DB_PORT),
    user: process.env.ROLLBACK_IT_DB_USERNAME,
    password: process.env.ROLLBACK_IT_DB_PASSWORD,
    database: process.env.ROLLBACK_IT_DB_NAME,
    charset: 'utf8mb4',
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    jsonStrings: true,
  };
  if (!config.host || !Number.isInteger(config.port) || !config.user || !config.password
    || !/_rollback_it$/.test(String(config.database || ''))) {
    throw new Error('integration target must be a dedicated database ending in _rollback_it');
  }
  return config;
}

async function databaseHash(factory, tables) {
  const connection = await factory();
  try {
    const content = [];
    for (const table of tables) {
      const [rows] = await connection.query(`SELECT * FROM \`${table}\` ORDER BY 1`);
      content.push([table, rows]);
    }
    return createHash('sha256').update(JSON.stringify(content)).digest('hex');
  } finally {
    await connection.end();
  }
}

test('MySQL 8.4 selective rollback is stale-safe, idempotent, transactional, and compute-preserving', {
  skip: !enabled,
  timeout: 120_000,
}, async () => {
  const targetConfig = integrationTargetConfig();
  const sourceConfig = rollbackSourceConfigFromEnv(process.env);
  assert.ok(sourceConfig, 'ROLLBACK_DB_* must point to the isolated read-only source');
  const targetFactory = async () => {
    const connection = await mysql.createConnection(targetConfig);
    await connection.execute("SET SESSION time_zone = '+00:00'");
    return connection;
  };
  const sourceFactory = async (config) => {
    const connection = await mysql.createConnection(config);
    await connection.execute("SET SESSION time_zone = '+08:00'");
    return connection;
  };
  const source = await mysql.createConnection(sourceConfig);
  const targetIdentity = await targetFactory();
  try {
    const [[sourceRow]] = await source.query('SELECT @@server_uuid AS server_uuid');
    const [[targetRow]] = await targetIdentity.query('SELECT @@server_uuid AS server_uuid');
    assert.notEqual(sourceRow.server_uuid, targetRow.server_uuid);
    const [[precisionRow]] = await source.query(
      "SELECT CAST(9007199254740993 AS UNSIGNED) AS large_id, CAST('{\"value\":9007199254740993}' AS JSON) AS payload",
    );
    assert.equal(String(precisionRow.large_id), '9007199254740993');
    assert.match(String(precisionRow.payload), /9007199254740993/);
  } finally {
    await source.end();
    await targetIdentity.end();
  }

  const now = new Date(process.env.ROLLBACK_IT_NOW || '2026-07-20T02:00:00.000Z');
  const actorUserId = Number(process.env.ROLLBACK_IT_ACTOR_USER_ID || 1);
  const initial = await previewAdminDataRollback({ actorUserId, now, env: process.env, connectionFactory: targetFactory, sourceConnectionFactory: sourceFactory });
  assert.equal(initial.summary.total, 0, 'integration target must initially match the normalized source');

  const computeHash = await databaseHash(targetFactory, ['fact_compute_usage_daily', 'biz_compute_target_monthly']);
  const accountHash = await databaseHash(targetFactory, ['dim_user', 'dim_role']);
  const connection = await targetFactory();
  const sourceReader = await mysql.createConnection(sourceConfig);
  let laborId;
  let deletedLaborId;
  let openingId;
  let trialId;
  let sourceCustomerName;
  let identityTrialId;
  const largeAddedId = '9007199254740993';
  try {
    const [laborRows] = await connection.query(
      'SELECT labor_cost_id FROM biz_labor_cost_monthly ORDER BY labor_cost_id LIMIT 2',
    );
    assert.equal(laborRows.length, 2);
    laborId = laborRows[0].labor_cost_id;
    deletedLaborId = laborRows[1].labor_cost_id;
    const [externalRows] = await connection.query(
      "SELECT id FROM fact_opening_account_daily WHERE opening_metric_type = 'external_compute_new_customer'",
    );
    const externalIds = new Set(externalRows.map((row) => String(row.id)));
    const [openingRows] = await sourceReader.query(
      "SELECT id FROM fact_opening_account_daily WHERE opening_metric_type IS NULL OR opening_metric_type <> 'external_compute_new_customer' ORDER BY id LIMIT 100",
    );
    openingId = openingRows.find((row) => !externalIds.has(String(row.id)))?.id;
    assert.ok(openingId != null);
    const [trialRows] = await sourceReader.query(
      'SELECT trial_id, customer_name FROM fact_presale_trial WHERE customer_name IS NOT NULL ORDER BY trial_id LIMIT 1',
    );
    assert.equal(trialRows.length, 1);
    trialId = trialRows[0].trial_id;
    sourceCustomerName = trialRows[0].customer_name;
    const [targetTrialRows] = await connection.query(
      'SELECT * FROM fact_presale_trial ORDER BY trial_id LIMIT 2',
    );
    assert.equal(targetTrialRows.length, 2);
    assert.equal(String(targetTrialRows[0].trial_id), String(trialId));
    const identityTrial = targetTrialRows[1];
    identityTrialId = identityTrial.trial_id;

    await connection.execute(
      'UPDATE biz_labor_cost_monthly SET amount_yuan = amount_yuan + 123.45 WHERE labor_cost_id = ?',
      [laborId],
    );
    await connection.execute('DELETE FROM biz_labor_cost_monthly WHERE labor_cost_id = ?', [deletedLaborId]);
    await connection.execute(
      "UPDATE fact_presale_trial SET customer_name = CONCAT(customer_name, ' ') WHERE trial_id = ?",
      [trialId],
    );
    await connection.execute('DELETE FROM fact_presale_trial WHERE trial_id = ?', [identityTrialId]);
    const identityColumns = Object.keys(identityTrial).filter((column) => column !== 'trial_id');
    const [identityInsert] = await connection.execute(
      `INSERT INTO fact_presale_trial (${identityColumns.map((column) => `\`${column}\``).join(', ')}) VALUES (${identityColumns.map(() => '?').join(', ')})`,
      identityColumns.map((column) => identityTrial[column]),
    );
    assert.notEqual(String(identityInsert.insertId), String(identityTrialId));
    await connection.execute(
      "INSERT INTO biz_labor_cost_monthly (labor_cost_id, `year_month`, cost_type, department_id, amount_yuan) VALUES (?, '2199-12', 'rollback_it', NULL, 88.00)",
      [largeAddedId],
    );
    await connection.execute('DELETE FROM fact_opening_account_daily WHERE id = ?', [openingId]);
    await connection.execute(
      "INSERT INTO fact_opening_account_daily (id, stat_date, channel_id, staff_id, opening_count, opening_metric_type) VALUES (?, '2026-07-20', NULL, NULL, 777, 'external_compute_new_customer')",
      [openingId],
    );
  } finally {
    await sourceReader.end();
    await connection.end();
  }

  const preview = await previewAdminDataRollback({ actorUserId, now, env: process.env, connectionFactory: targetFactory, sourceConnectionFactory: sourceFactory });
  assert.ok(preview.summary.removeAdded >= 1);
  assert.ok(preview.summary.restoreModified >= 2);
  assert.ok(preview.summary.restoreDeleted >= 2);

  const concurrentWrite = await targetFactory();
  await concurrentWrite.execute(
    'UPDATE biz_labor_cost_monthly SET amount_yuan = amount_yuan + 1 WHERE labor_cost_id = ?',
    [laborId],
  );
  await concurrentWrite.end();
  await assert.rejects(executeAdminDataRollback({
    actorUserId,
    previewId: preview.previewId,
    password: 'integration-only',
    confirmation: preview.confirmation,
    now,
    env: process.env,
    connectionFactory: targetFactory,
    sourceConnectionFactory: sourceFactory,
    passwordVerifier: async () => true,
  }), (error) => error.code === 'ROLLBACK_PREVIEW_STALE');

  const freshPreview = await previewAdminDataRollback({ actorUserId, now, env: process.env, connectionFactory: targetFactory, sourceConnectionFactory: sourceFactory });
  const result = await executeAdminDataRollback({
    actorUserId,
    previewId: freshPreview.previewId,
    password: 'integration-only',
    confirmation: freshPreview.confirmation,
    now,
    env: process.env,
    connectionFactory: targetFactory,
    sourceConnectionFactory: sourceFactory,
    passwordVerifier: async () => true,
  });
  assert.equal(result.ok, true);
  assert.ok(result.auditId);
  const aligned = await previewAdminDataRollback({ actorUserId, now, env: process.env, connectionFactory: targetFactory, sourceConnectionFactory: sourceFactory });
  assert.equal(aligned.summary.total, 0);
  const exactTextCheck = await targetFactory();
  try {
    const [trialRows] = await exactTextCheck.execute(
      'SELECT customer_name FROM fact_presale_trial WHERE trial_id = ?',
      [trialId],
    );
    assert.equal(trialRows[0]?.customer_name, sourceCustomerName, 'trailing-space changes must be restored byte-exactly');
  } finally {
    await exactTextCheck.end();
  }
  const exactIdCheck = await targetFactory();
  try {
    const [largeRows] = await exactIdCheck.execute(
      'SELECT labor_cost_id FROM biz_labor_cost_monthly WHERE labor_cost_id = ?',
      [largeAddedId],
    );
    assert.equal(largeRows.length, 0, 'BIGINT id above Number.MAX_SAFE_INTEGER must be removed exactly');
  } finally {
    await exactIdCheck.end();
  }
  assert.equal(await databaseHash(targetFactory, ['fact_compute_usage_daily', 'biz_compute_target_monthly']), computeHash);
  assert.equal(await databaseHash(targetFactory, ['dim_user', 'dim_role']), accountHash);

  const idempotent = await executeAdminDataRollback({
    actorUserId,
    previewId: freshPreview.previewId,
    password: 'integration-only',
    confirmation: freshPreview.confirmation,
    now,
    env: process.env,
    connectionFactory: targetFactory,
    sourceConnectionFactory: async () => { throw new Error('source must not be reopened'); },
    passwordVerifier: async () => true,
  });
  assert.equal(idempotent.alreadyApplied, true);
  assert.equal(String(idempotent.auditId), String(result.auditId));

  const failureMutation = await targetFactory();
  await failureMutation.execute(
    'UPDATE biz_labor_cost_monthly SET amount_yuan = amount_yuan + 5 WHERE labor_cost_id = ?',
    [laborId],
  );
  await failureMutation.end();
  const failurePreview = await previewAdminDataRollback({ actorUserId, now, env: process.env, connectionFactory: targetFactory, sourceConnectionFactory: sourceFactory });
  const beforeFailure = await databaseHash(targetFactory, BUSINESS_ROLLBACK_TABLES);
  const failingFactory = async () => {
    const failingConnection = await targetFactory();
    const execute = failingConnection.execute.bind(failingConnection);
    failingConnection.execute = async (sql, params) => {
      if (/^DELETE l FROM/.test(String(sql).trim()) && String(sql).includes('biz_labor_cost_monthly')) {
        throw new Error('injected write failure');
      }
      return execute(sql, params);
    };
    return failingConnection;
  };
  await assert.rejects(executeAdminDataRollback({
    actorUserId,
    previewId: failurePreview.previewId,
    password: 'integration-only',
    confirmation: failurePreview.confirmation,
    now,
    env: process.env,
    connectionFactory: failingFactory,
    sourceConnectionFactory: sourceFactory,
    passwordVerifier: async () => true,
  }), /injected write failure/);
  assert.equal(await databaseHash(targetFactory, BUSINESS_ROLLBACK_TABLES), beforeFailure);

  const cleanupPreview = await previewAdminDataRollback({ actorUserId, now, env: process.env, connectionFactory: targetFactory, sourceConnectionFactory: sourceFactory });
  await executeAdminDataRollback({
    actorUserId,
    previewId: cleanupPreview.previewId,
    password: 'integration-only',
    confirmation: cleanupPreview.confirmation,
    now,
    env: process.env,
    connectionFactory: targetFactory,
    sourceConnectionFactory: sourceFactory,
    passwordVerifier: async () => true,
  });
});
