import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

import mysql from 'mysql2/promise';

import {
  cleanupExpiredDailyDataCorrections,
  executeDailyDataCorrection,
  executeDailyDataUndo,
  getDailyDataCorrectionRequest,
  getPendingCorrectionImpact,
  listDailyDataHistory,
  listDailyDataRows,
  previewDailyDataCorrection,
  previewDailyDataUndo,
  supersedeCorrectionsForDatasets,
} from './dailyDataCorrection.js';

const enabled = process.env.DAILY_DATA_CORRECTION_INTEGRATION_TEST === '1';

function integrationConfig() {
  const config = {
    host: process.env.DAILY_DATA_IT_DB_HOST,
    port: Number(process.env.DAILY_DATA_IT_DB_PORT),
    user: process.env.DAILY_DATA_IT_DB_USERNAME,
    password: process.env.DAILY_DATA_IT_DB_PASSWORD,
    database: process.env.DAILY_DATA_IT_DB_NAME,
    charset: 'utf8mb4',
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
  };
  if (!config.host || !Number.isInteger(config.port) || !config.user
    || !/_daily_correction_it$/.test(String(config.database || ''))) {
    throw new Error('integration database must end in _daily_correction_it');
  }
  return config;
}

test('MySQL correction is idempotent, ETag-safe, auditable, and reverses within 30 days', {
  skip: !enabled,
  timeout: 120_000,
}, async () => {
  const config = integrationConfig();
  const actorPassword = process.env.DAILY_DATA_IT_PASSWORD;
  const actorUsername = process.env.DAILY_DATA_IT_USERNAME;
  assert.ok(actorPassword, 'DAILY_DATA_IT_PASSWORD is required for the undo password check');
  const connectionFactory = async () => mysql.createConnection(config);
  const admin = await connectionFactory();
  let actorUserId;
  try {
    const [users] = await admin.execute(`
      SELECT u.user_id
      FROM dim_user u JOIN dim_role r ON r.role_key = u.role
      WHERE u.is_enabled = 1 AND r.role_key = 'super_admin'
        AND r.can_access_maintenance = 1 AND r.can_write_business_data = 1
        AND (? IS NULL OR u.username = ?)
      ORDER BY u.user_id LIMIT 1
    `, [actorUsername || null, actorUsername || null]);
    actorUserId = users[0]?.user_id;
    assert.ok(actorUserId, 'integration database needs one enabled super-admin maintenance writer');
  } finally {
    await admin.end();
  }

  const now = new Date('2026-07-20T02:00:00.000Z');
  const requestKey = `daily-it-${Date.now()}`;
  const preview = await previewDailyDataCorrection({
    actorUserId,
    requestKey,
    dataset: 'opening_daily',
    operation: 'insert',
    values: {
      stat_date: '2026-07-20', opening_count: 3, opening_metric_type: 'business',
    },
    now,
    connectionFactory,
  });
  const executed = await executeDailyDataCorrection({ actorUserId, requestId: preview.requestId, now, connectionFactory });
  assert.equal(executed.ok, true);
  assert.equal(executed.version, '1');
  const repeated = await executeDailyDataCorrection({ actorUserId, requestId: preview.requestId, now, connectionFactory });
  assert.equal(repeated.changeSetId, executed.changeSetId);
  assert.equal(repeated.alreadyApplied, true);

  const request = await getDailyDataCorrectionRequest({ actorUserId, requestId: preview.requestId, connectionFactory });
  assert.equal(request.status, 'committed');
  const rows = await listDailyDataRows({ dataset: 'opening_daily', from: '2026-07-20', to: '2026-07-20', connectionFactory });
  const inserted = rows.rows.find((row) => row.recordUid === executed.recordUid);
  assert.ok(inserted);

  const stale = await previewDailyDataCorrection({
    actorUserId,
    requestKey: `${requestKey}-stale`,
    dataset: 'opening_daily',
    operation: 'update',
    recordUid: executed.recordUid,
    expectedVersion: '999',
    values: { opening_count: 4 },
    now,
    connectionFactory,
  });
  await assert.rejects(
    executeDailyDataCorrection({ actorUserId, requestId: stale.requestId, now, connectionFactory }),
    (error) => error.code === 'DAILY_DATA_VERSION_CONFLICT',
  );

  const undoPreview = await previewDailyDataUndo({ actorUserId, changeSetId: executed.changeSetId, now, connectionFactory });
  const undone = await executeDailyDataUndo({
    actorUserId,
    changeSetId: executed.changeSetId,
    previewToken: undoPreview.previewToken,
    requestKey: `${requestKey}-undo`,
    password: actorPassword,
    now,
    connectionFactory,
  });
  assert.equal(undone.ok, true);
  const history = await listDailyDataHistory({ dataset: 'opening_daily', connectionFactory });
  assert.ok(history.items.some((item) => item.changeSetId === executed.changeSetId));
  const after = await listDailyDataRows({ dataset: 'opening_daily', from: '2026-07-20', to: '2026-07-20', connectionFactory });
  assert.equal(after.rows.some((row) => row.recordUid === executed.recordUid), false);
});

test('MySQL 8.4 daily correction safety matrix covers six datasets and protected sources', {
  skip: !enabled,
  timeout: 180_000,
}, async () => {
  const config = integrationConfig();
  const actorPassword = process.env.DAILY_DATA_IT_PASSWORD;
  const actorUsername = process.env.DAILY_DATA_IT_USERNAME;
  assert.ok(actorPassword, 'DAILY_DATA_IT_PASSWORD is required for destructive integration checks');
  const connectionFactory = async () => mysql.createConnection(config);
  const admin = await connectionFactory();
  const now = new Date('2026-07-20T02:00:00.000Z');
  const tag = `ddit${Date.now().toString(36)}`;
  const key = (suffix) => `${tag}-${suffix}`;
  const idBase = 7_000_000_000_000n + BigInt(Date.now() % 1_000_000_000);
  const ids = {
    channel: idBase.toString(),
    department: (idBase + 1n).toString(),
    version: (idBase + 2n).toString(),
    staff: (idBase + 3n).toString(),
  };
  const dimensions = {
    channel: key('channel'), department: key('department'), version: key('version'), staff: key('staff'),
  };
  const factUids = new Set();
  const initialStates = new Map();
  let actorUserId;
  let specializedBatchId;

  const executeOne = async ({ dataset, operation, recordUid, expectedVersion, values, date, suffix }) => {
    const requestKey = key(suffix);
    const preview = await previewDailyDataCorrection({
      actorUserId,
      requestKey,
      date,
      reason: `集成测试精确修正 ${tag}`,
      changes: [{ dataset, operation, recordUid, expectedVersion, values }],
      now,
      connectionFactory,
    });
    const result = await executeDailyDataCorrection({
      actorUserId,
      previewId: preview.previewId,
      requestKey,
      ...(operation === 'delete' ? { password: actorPassword, confirmation: `删除${date}日数据` } : {}),
      now,
      connectionFactory,
    });
    return { preview, result };
  };

  const rowForUid = async (dataset, date, recordUid) => {
    const result = await listDailyDataRows({
      dataset,
      from: date,
      to: date,
      now,
      limit: 200,
      connectionFactory,
    });
    return result.rows.find((row) => row.recordUid === recordUid) || null;
  };

  const protectedHashes = async () => {
    const queries = {
      compute: [
        `SELECT SHA2(JSON_ARRAY(record_uid, CAST(stat_date AS CHAR), channel_id, staff_id,
                  opening_count, opening_metric_type), 256) AS row_hash
           FROM fact_opening_account_daily WHERE record_uid = ?`,
        protectedUids.compute,
      ],
      customer: [
        `SELECT SHA2(JSON_ARRAY(record_uid, CAST(stat_date AS CHAR), staff_id, channel_id, version_id,
                  order_no, customer_name, CAST(sales_amount_yuan AS CHAR), CAST(price_amount_yuan AS CHAR),
                  CAST(refund_amount_yuan AS CHAR), order_type, source_workbook, source_sheet), 256) AS row_hash
           FROM fact_revenue_order WHERE record_uid = ?`,
        protectedUids.customer,
      ],
      manual: [
        `SELECT SHA2(JSON_ARRAY(record_uid, CAST(stat_date AS CHAR), channel_id, staff_id, department_id,
                  version_id, order_type, CAST(recovered_amount_yuan AS CHAR), actual_opening_count,
                  order_count), 256) AS row_hash
           FROM fact_revenue_daily WHERE record_uid = ?`,
        protectedUids.manual,
      ],
    };
    const hashes = {};
    for (const [name, [sql, uid]] of Object.entries(queries)) {
      const [rows] = await admin.execute(sql, [uid]);
      assert.equal(rows.length, 1, `${name} protected fixture must exist`);
      hashes[name] = rows[0].row_hash;
    }
    return hashes;
  };

  const purgeTaggedJournals = async () => {
    const [sets] = await admin.execute(
      `SELECT CAST(change_set_id AS CHAR) AS change_set_id
         FROM business_daily_change_set
        WHERE actor_user_id = ? AND request_key LIKE ?`,
      [actorUserId, `${tag}-%`],
    );
    const changeSetIds = sets.map((row) => String(row.change_set_id));
    if (changeSetIds.length) {
      const placeholders = changeSetIds.map(() => '?').join(', ');
      await admin.execute(
        `DELETE FROM admin_audit_log
          WHERE target_type = 'daily_data_correction' AND target_id IN (${placeholders})`,
        changeSetIds,
      );
    }
    await admin.execute(
      `DELETE FROM business_daily_change_request
        WHERE actor_user_id = ? AND (request_key LIKE ? OR request_id LIKE ?)`,
      [actorUserId, `${tag}-%`, `${tag}-%`],
    );
    if (changeSetIds.length) {
      await admin.execute(
        `DELETE FROM business_daily_change_set WHERE change_set_id IN (${changeSetIds.map(() => '?').join(', ')})`,
        changeSetIds,
      );
    }
    if (factUids.size) {
      await admin.execute(
        `DELETE FROM business_daily_record_head WHERE record_uid IN (${[...factUids].map(() => '?').join(', ')})`,
        [...factUids],
      );
    }
    await admin.execute(
      `UPDATE business_daily_dataset_state SET last_change_set_id = NULL
        WHERE dataset_key IN ('revenue_daily', 'revenue_order', 'opening_daily',
                              'version_sales_daily', 'renewal_daily', 'delivery_order')`,
    );
  };

  const protectedUids = {
    compute: randomUUID(),
    customer: randomUUID(),
    specialized: randomUUID(),
    manual: randomUUID(),
    orderAnchor: randomUUID(),
  };
  Object.values(protectedUids).forEach((uid) => factUids.add(uid));

  try {
    const [users] = await admin.execute(`
      SELECT u.user_id
      FROM dim_user u JOIN dim_role r ON r.role_key = u.role
      WHERE u.is_enabled = 1 AND r.role_key = 'super_admin'
        AND r.can_access_maintenance = 1 AND r.can_write_business_data = 1
        AND (? IS NULL OR u.username = ?)
      ORDER BY u.user_id LIMIT 1
    `, [actorUsername || null, actorUsername || null]);
    actorUserId = users[0]?.user_id;
    assert.ok(actorUserId, 'integration database needs one enabled super-admin maintenance writer');

    const [stateRows] = await admin.execute(
      `SELECT dataset_key, CAST(generation AS CHAR) AS generation,
              CAST(last_change_set_id AS CHAR) AS last_change_set_id
         FROM business_daily_dataset_state`,
    );
    stateRows.forEach((row) => initialStates.set(row.dataset_key, {
      generation: String(row.generation),
      lastChangeSetId: row.last_change_set_id == null ? null : String(row.last_change_set_id),
    }));

    await admin.execute(
      `INSERT INTO dim_channel (channel_id, channel_key, channel_name, is_enabled)
       VALUES (?, ?, ?, 1)`,
      [ids.channel, dimensions.channel, `集成渠道 ${tag}`],
    );
    await admin.execute(
      `INSERT INTO dim_department
         (department_id, department_code, department_name, parent_id, sort_order, is_enabled)
       VALUES (?, ?, ?, NULL, 9999, 1)`,
      [ids.department, dimensions.department, `集成组织 ${tag}`],
    );
    await admin.execute(
      `INSERT INTO dim_product_version
         (version_id, version_key, version_name, standard_price_yuan, version_type, sort_order, is_trial, is_enabled)
       VALUES (?, ?, ?, '0.00', 'integration', 9999, 0, 1)`,
      [ids.version, dimensions.version, `集成版本 ${tag}`],
    );
    await admin.execute(
      `INSERT INTO dim_staff
         (staff_id, staff_code, staff_name, department_id, channel_key,
          is_sales, is_delivery, is_success, is_enabled)
       VALUES (?, ?, ?, ?, ?, 1, 1, 0, 1)`,
      [ids.staff, dimensions.staff, `集成人员 ${tag}`, ids.department, dimensions.channel],
    );

    await admin.execute(
      `INSERT INTO fact_opening_account_daily
         (record_uid, stat_date, channel_id, staff_id, opening_count, opening_metric_type)
       VALUES (?, '2004-01-02', ?, ?, 77, 'external_compute_new_customer')`,
      [protectedUids.compute, ids.channel, ids.staff],
    );
    await admin.execute(
      `INSERT INTO fact_revenue_order
         (record_uid, stat_date, staff_id, channel_id, version_id, order_no, customer_name,
          sales_amount_yuan, price_amount_yuan, refund_amount_yuan, order_type,
          source_workbook, source_sheet)
       VALUES (?, '2004-01-03', ?, ?, ?, ?, '受保护客户', '88.88', '99.99', '1.11', 'new', ?, '销售回款表明细')`,
      [protectedUids.customer, ids.staff, ids.channel, ids.version, key('customer-order'), key('customer-workbook')],
    );
    const [specializedBatch] = await admin.execute(
      `INSERT INTO import_batch
         (module, file_name, total_rows, success_rows, failed_rows, created_at)
       VALUES ('june-business-details', ?, 1, 1, 0, NOW())`,
      [key('june-workbook')],
    );
    specializedBatchId = String(specializedBatch.insertId);
    await admin.execute(
      `INSERT INTO fact_revenue_order
         (record_uid, stat_date, staff_id, channel_id, version_id, order_no, customer_name,
          sales_amount_yuan, price_amount_yuan, refund_amount_yuan, order_type,
          source_workbook, source_sheet, import_batch_id)
       VALUES (?, '2004-01-05', ?, ?, ?, ?, '专项导入原客户', '66.66', '66.66', '0.00',
               'new', ?, '销售回款表明细', ?)`,
      [protectedUids.specialized, ids.staff, ids.channel, ids.version,
        key('specialized-order'), key('june-workbook'), specializedBatchId],
    );
    await admin.execute(
      `INSERT INTO fact_revenue_daily
         (record_uid, stat_date, channel_id, staff_id, department_id, version_id, order_type,
          recovered_amount_yuan, actual_opening_count, order_count)
       VALUES (?, '2005-01-04', ?, ?, ?, ?, 'manual_department', '123.45', 6, 7)`,
      [protectedUids.manual, ids.channel, ids.staff, ids.department, ids.version],
    );
    await admin.execute(
      `INSERT INTO fact_revenue_order
         (record_uid, stat_date, staff_id, channel_id, version_id, order_no, customer_name,
          sales_amount_yuan, price_amount_yuan, refund_amount_yuan, order_type,
          source_workbook, source_sheet)
       VALUES (?, '2002-02-01', ?, ?, ?, ?, '年度权威锚点', '1.00', '1.00', '0.00', 'new', ?, 'integration-anchor')`,
      [protectedUids.orderAnchor, ids.staff, ids.channel, ids.version, key('authority-anchor'), tag],
    );
    const hashesBefore = await protectedHashes();

    for (const [dataset, date, recordUid] of [
      ['opening_daily', '2004-01-02', protectedUids.compute],
      ['revenue_order', '2004-01-03', protectedUids.customer],
      ['revenue_daily', '2005-01-04', protectedUids.manual],
    ]) {
      await assert.rejects(
        previewDailyDataCorrection({
          actorUserId,
          requestKey: key(`protected-${dataset}`),
          date,
          reason: `验证受保护来源 ${tag}`,
          changes: [{ dataset, operation: 'delete', recordUid, expectedVersion: '1', values: {} }],
          now,
          connectionFactory,
        }),
        (error) => error.code === 'DAILY_DATA_RECORD_NOT_FOUND',
      );
      const listed = await rowForUid(dataset, date, recordUid);
      assert.equal(listed, null, `${dataset} protected source must not be listed`);
    }

    const specializedListed = await rowForUid('revenue_order', '2004-01-05', protectedUids.specialized);
    assert.ok(specializedListed, 'same-sheet specialized batch order must remain editable');
    const specializedUpdate = await executeOne({
      dataset: 'revenue_order', operation: 'update', recordUid: protectedUids.specialized,
      expectedVersion: specializedListed.version, values: { customer_name: '专项导入修正客户' },
      date: '2004-01-05', suffix: 'specialized-update',
    });
    assert.equal(
      (await rowForUid('revenue_order', '2004-01-05', protectedUids.specialized)).values.customer_name,
      '专项导入修正客户',
    );
    const specializedUndoPreview = await previewDailyDataUndo({
      actorUserId, changeSetId: specializedUpdate.result.changeSetId, now, connectionFactory,
    });
    await executeDailyDataUndo({
      actorUserId,
      changeSetId: specializedUpdate.result.changeSetId,
      previewToken: specializedUndoPreview.previewToken,
      requestKey: key('specialized-update-undo'),
      password: actorPassword,
      now,
      connectionFactory,
    });
    assert.equal(
      (await rowForUid('revenue_order', '2004-01-05', protectedUids.specialized)).values.customer_name,
      '专项导入原客户',
    );

    const cases = [
      {
        dataset: 'revenue_daily', date: '2001-02-03',
        insert: {
          stat_date: '2001-02-03', channel_key: dimensions.channel, staff_code: dimensions.staff,
          department_code: dimensions.department, version_key: dimensions.version, order_type: 'new',
          recovered_amount_yuan: '9007199254740993.25', actual_opening_count: 4, order_count: 2,
        },
        update: { recovered_amount_yuan: '9007199254740993.26', actual_opening_count: 5 },
        exact: { recovered_amount_yuan: '9007199254740993.26', actual_opening_count: 5 },
      },
      {
        dataset: 'revenue_order', date: '2002-02-03',
        insert: {
          stat_date: '2002-02-03', staff_code: dimensions.staff, channel_key: dimensions.channel,
          source_code: null, version_key: dimensions.version, order_no: key('web-order'), customer_name: '原客户',
          sales_amount_yuan: '123.45', price_amount_yuan: '150.00', refund_amount_yuan: '0.01',
          order_type: 'new', remark: '集成测试',
        },
        update: { sales_amount_yuan: '223.45', customer_name: '修正客户' },
        exact: { sales_amount_yuan: '223.45', customer_name: '修正客户' },
      },
      {
        dataset: 'opening_daily', date: '2003-02-03',
        insert: {
          stat_date: '2003-02-03', channel_key: dimensions.channel, staff_code: dimensions.staff,
          opening_count: 2, opening_metric_type: key('opening').slice(0, 30),
        },
        update: { opening_count: 3 }, exact: { opening_count: 3 },
      },
      {
        dataset: 'version_sales_daily', date: '2003-02-03', largeVersion: true,
        insert: {
          stat_date: '2003-02-03', version_key: dimensions.version, channel_key: dimensions.channel,
          units: 4, recovered_amount_yuan: '345.67', mom_rate: '-1.25',
        },
        update: { units: 5, recovered_amount_yuan: '445.67' },
        exact: { units: 5, recovered_amount_yuan: '445.67' },
      },
      {
        dataset: 'renewal_daily', date: '2003-02-03',
        insert: {
          stat_date: '2003-02-03', channel_key: dimensions.channel, version_key: dimensions.version,
          due_count: 8, renewed_count: 7, renewal_amount_yuan: '456.78',
        },
        update: { renewed_count: 8, renewal_amount_yuan: '556.78' },
        exact: { renewed_count: 8, renewal_amount_yuan: '556.78' },
      },
      {
        dataset: 'delivery_order', date: '2003-02-03',
        insert: {
          delivery_order_code: key('delivery'), delivery_date: '2003-02-03',
          engineer_staff_code: dimensions.staff, customer_name: '交付客户',
          order_price_yuan: '567.89', knowledge_base_configured: true,
        },
        update: { customer_name: '修正交付客户', order_price_yuan: '667.89' },
        exact: { customer_name: '修正交付客户', order_price_yuan: '667.89' },
      },
    ];
    let laterEditChangeSetId;
    for (const item of cases) {
      const recordUid = randomUUID();
      factUids.add(recordUid);
      const inserted = await executeOne({
        dataset: item.dataset,
        operation: 'insert',
        recordUid,
        values: item.insert,
        date: item.date,
        suffix: `crud-${item.dataset}-insert`,
      });
      assert.equal(inserted.result.version, '1');
      assert.equal(typeof inserted.result.changeSetId, 'string');
      let expectedVersion = '1';
      if (item.largeVersion) {
        await admin.execute(
          `UPDATE business_daily_record_head SET version = 9007199254740993
            WHERE dataset_key = ? AND record_uid = ?`,
          [item.dataset, recordUid],
        );
        const large = await rowForUid(item.dataset, item.date, recordUid);
        assert.equal(large.version, '9007199254740993');
        assert.equal(large.etag, '"9007199254740993"');
        expectedVersion = '9007199254740993';
      }
      const updated = await executeOne({
        dataset: item.dataset,
        operation: 'update',
        recordUid,
        expectedVersion,
        values: item.update,
        date: item.date,
        suffix: `crud-${item.dataset}-update`,
      });
      const expectedAfterVersion = item.largeVersion ? '9007199254740994' : '2';
      assert.equal(updated.result.version, expectedAfterVersion);
      const row = await rowForUid(item.dataset, item.date, recordUid);
      assert.ok(row);
      assert.equal(typeof row.rowId, 'string');
      assert.equal(row.version, expectedAfterVersion);
      for (const [field, value] of Object.entries(item.exact)) assert.equal(row.values[field], value);
      const deleteRequestKey = key(`crud-${item.dataset}-delete`);
      const deletion = await previewDailyDataCorrection({
        actorUserId,
        requestKey: deleteRequestKey,
        date: item.date,
        reason: `集成测试删除验证 ${tag}`,
        changes: [{
          dataset: item.dataset,
          operation: 'delete',
          recordUid,
          expectedVersion: expectedAfterVersion,
          values: {},
        }],
        now,
        connectionFactory,
      });
      assert.equal(deletion.requiresPassword, true);
      assert.equal(deletion.confirmation, `删除${item.date}日数据`);
      if (item.dataset === 'opening_daily') {
        await assert.rejects(
          executeDailyDataCorrection({
            actorUserId, previewId: deletion.previewId, requestKey: deleteRequestKey,
            password: actorPassword, confirmation: '删除错误日期日数据', now, connectionFactory,
          }),
          (error) => error.code === 'DAILY_DATA_DELETE_CONFIRMATION_INVALID',
        );
        await assert.rejects(
          executeDailyDataCorrection({
            actorUserId, previewId: deletion.previewId, requestKey: deleteRequestKey,
            password: 'definitely-wrong-password', confirmation: `删除${item.date}日数据`, now, connectionFactory,
          }),
          (error) => error.code === 'DAILY_DATA_PASSWORD_INVALID',
        );
      }
      const deleted = await executeDailyDataCorrection({
        actorUserId,
        previewId: deletion.previewId,
        requestKey: deleteRequestKey,
        password: actorPassword,
        confirmation: `删除${item.date}日数据`,
        now,
        connectionFactory,
      });
      assert.equal(deleted.version, (BigInt(expectedAfterVersion) + 1n).toString());
      assert.equal(await rowForUid(item.dataset, item.date, recordUid), null);
      if (item.dataset === 'opening_daily') laterEditChangeSetId = updated.result.changeSetId;
    }
    await assert.rejects(
      previewDailyDataUndo({ actorUserId, changeSetId: laterEditChangeSetId, now, connectionFactory }),
      (error) => error.code === 'DAILY_DATA_UNDO_STALE',
    );

    const [anchorRows] = await admin.execute(
      `SELECT record_uid FROM fact_revenue_order WHERE record_uid = ?`,
      [protectedUids.orderAnchor],
    );
    assert.equal(anchorRows.length, 1);
    await assert.rejects(
      previewDailyDataCorrection({
        actorUserId,
        requestKey: key('last-order-delete'),
        date: '2002-02-01',
        reason: `验证年度权威来源 ${tag}`,
        changes: [{
          dataset: 'revenue_order', operation: 'delete', recordUid: protectedUids.orderAnchor,
          expectedVersion: '1', values: {},
        }],
        now,
        connectionFactory,
      }),
      (error) => error.code === 'DAILY_DATA_REVENUE_AUTHORITY_SWITCH_FORBIDDEN'
        && error.details?.projectedCount === 0,
    );

    await admin.execute(
      `INSERT INTO fact_revenue_monthly_override
         (\`year_month\`, department_id, channel_id, recovered_amount_yuan, actual_opening_count, order_count)
       VALUES ('2001-03', ?, ?, '10.00', 1, 1)`,
      [ids.department, ids.channel],
    );
    await assert.rejects(
      previewDailyDataCorrection({
        actorUserId,
        requestKey: key('monthly-override'),
        date: '2001-03-04',
        reason: `验证月度覆盖保护 ${tag}`,
        changes: [{
          dataset: 'revenue_daily', operation: 'insert', recordUid: randomUUID(),
          values: {
            stat_date: '2001-03-04', channel_key: dimensions.channel, staff_code: dimensions.staff,
            department_code: dimensions.department, version_key: dimensions.version, order_type: 'new',
            recovered_amount_yuan: '10.00', actual_opening_count: 1, order_count: 1,
          },
        }],
        now,
        connectionFactory,
      }),
      (error) => error.code === 'DAILY_DATA_REVENUE_MONTHLY_OVERRIDE',
    );

    const nullKeyDate = '2006-01-06';
    const baselineUid = randomUUID();
    const rolledBackDeliveryUid = randomUUID();
    const conflictingUid = randomUUID();
    [baselineUid, rolledBackDeliveryUid, conflictingUid].forEach((uid) => factUids.add(uid));
    const nullMetric = key('null-natural').slice(0, 30);
    const baseline = await executeOne({
      dataset: 'opening_daily', operation: 'insert', recordUid: baselineUid,
      date: nullKeyDate, suffix: 'null-baseline',
      values: {
        stat_date: nullKeyDate, channel_key: null, staff_code: null,
        opening_count: 1, opening_metric_type: nullMetric,
      },
    });
    const atomicKey = key('atomic-rollback');
    const atomicPreview = await previewDailyDataCorrection({
      actorUserId,
      requestKey: atomicKey,
      date: nullKeyDate,
      reason: `验证跨类型原子回滚 ${tag}`,
      changes: [
        {
          dataset: 'delivery_order', operation: 'insert', recordUid: rolledBackDeliveryUid,
          values: {
            delivery_order_code: key('rolled-back-delivery'), delivery_date: nullKeyDate,
            engineer_staff_code: dimensions.staff, customer_name: '必须回滚',
            order_price_yuan: '12.34', knowledge_base_configured: false,
          },
        },
        {
          dataset: 'opening_daily', operation: 'insert', recordUid: conflictingUid,
          values: {
            stat_date: nullKeyDate, channel_key: null, staff_code: null,
            opening_count: 2, opening_metric_type: nullMetric,
          },
        },
      ],
      now,
      connectionFactory,
    });
    await assert.rejects(
      executeDailyDataCorrection({
        actorUserId, previewId: atomicPreview.previewId, requestKey: atomicKey, now, connectionFactory,
      }),
      (error) => error.code === 'DAILY_DATA_NATURAL_KEY_CONFLICT',
    );
    assert.equal(await rowForUid('delivery_order', nullKeyDate, rolledBackDeliveryUid), null);
    assert.equal((await rowForUid('opening_daily', nullKeyDate, baselineUid)).values.opening_count, 1);
    const atomicRequest = await getDailyDataCorrectionRequest({
      actorUserId, requestId: atomicPreview.previewId, connectionFactory,
    });
    assert.equal(atomicRequest.status, 'previewed');
    await executeOne({
      dataset: 'opening_daily', operation: 'delete', recordUid: baselineUid,
      expectedVersion: baseline.result.version, values: {}, date: nullKeyDate, suffix: 'null-baseline-delete',
    });

    assert.deepEqual(await protectedHashes(), hashesBefore);
    await purgeTaggedJournals();

    const partialDate = '2008-01-08';
    const partialOpeningUid = randomUUID();
    const partialDeliveryUid = randomUUID();
    [partialOpeningUid, partialDeliveryUid].forEach((uid) => factUids.add(uid));
    const partialKey = key('partial-batch');
    const partialPreview = await previewDailyDataCorrection({
      actorUserId,
      requestKey: partialKey,
      date: partialDate,
      reason: `验证部分数据集覆盖 ${tag}`,
      changes: [
        {
          dataset: 'opening_daily', operation: 'insert', recordUid: partialOpeningUid,
          values: {
            stat_date: partialDate, channel_key: dimensions.channel, staff_code: dimensions.staff,
            opening_count: 9, opening_metric_type: key('partial').slice(0, 30),
          },
        },
        {
          dataset: 'delivery_order', operation: 'insert', recordUid: partialDeliveryUid,
          values: {
            delivery_order_code: key('partial-delivery'), delivery_date: partialDate,
            engineer_staff_code: dimensions.staff, customer_name: '部分覆盖客户',
            order_price_yuan: '88.00', knowledge_base_configured: true,
          },
        },
      ],
      now,
      connectionFactory,
    });
    const partial = await executeDailyDataCorrection({
      actorUserId, previewId: partialPreview.previewId, requestKey: partialKey, now, connectionFactory,
    });
    assert.equal(partial.changeCount, 2);
    const [committedPayload] = await admin.execute(
      `SELECT payload_json FROM business_daily_change_request WHERE request_id = ?`,
      [partialPreview.previewId],
    );
    assert.equal(committedPayload[0].payload_json, null);
    const beforeSupersede = await getPendingCorrectionImpact(admin, {
      datasets: ['opening_daily', 'delivery_order'],
    });
    assert.deepEqual(beforeSupersede.datasets, ['delivery_order', 'opening_daily']);
    assert.equal(beforeSupersede.changeCount, 2);
    await admin.beginTransaction();
    let supersession;
    try {
      supersession = await supersedeCorrectionsForDatasets(admin, {
        datasets: ['opening_daily'], source: 'full_excel_import', actorUserId,
      });
      await admin.commit();
    } catch (error) {
      await admin.rollback();
      throw error;
    }
    assert.equal(supersession.supersededItemCount, 1);
    const afterSupersede = await getPendingCorrectionImpact(admin, {
      datasets: ['opening_daily', 'delivery_order'],
    });
    assert.deepEqual(afterSupersede.datasets, ['delivery_order']);
    assert.equal(afterSupersede.changeCount, 1);
    const history = await listDailyDataHistory({ actorUserId, now, connectionFactory });
    const partialHistory = history.items.find((item) => item.changeSetId === partial.changeSetId);
    assert.equal(partialHistory.status, 'partially_superseded');
    assert.equal(partialHistory.pendingExcelSync, true);
    assert.equal(partialHistory.undoable, false);
    await assert.rejects(
      previewDailyDataUndo({ actorUserId, changeSetId: partial.changeSetId, now, connectionFactory }),
      (error) => error.code === 'DAILY_DATA_UNDO_SUPERSEDED',
    );

    const tamperedUid = randomUUID();
    factUids.add(tamperedUid);
    const tamperKey = key('tampered-preview');
    const tampered = await previewDailyDataCorrection({
      actorUserId,
      requestKey: tamperKey,
      date: '2009-01-09',
      reason: `验证请求防篡改 ${tag}`,
      changes: [{
        dataset: 'renewal_daily', operation: 'insert', recordUid: tamperedUid,
        values: {
          stat_date: '2009-01-09', channel_key: dimensions.channel, version_key: dimensions.version,
          due_count: 1, renewed_count: 1, renewal_amount_yuan: '9.99',
        },
      }],
      now,
      connectionFactory,
    });
    await admin.execute(
      `UPDATE business_daily_change_request
          SET payload_json = JSON_SET(payload_json, '$.reason', '数据库中被篡改的原因')
        WHERE request_id = ?`,
      [tampered.previewId],
    );
    await assert.rejects(
      executeDailyDataCorrection({
        actorUserId, previewId: tampered.previewId, requestKey: tamperKey, now, connectionFactory,
      }),
      (error) => error.code === 'DAILY_DATA_REQUEST_TAMPERED',
    );
    assert.equal(await rowForUid('renewal_daily', '2009-01-09', tamperedUid), null);

    await admin.execute(
      `UPDATE business_daily_change_set
          SET undo_expires_at = '2026-07-01 00:00:00'
        WHERE change_set_id = ?`,
      [partial.changeSetId],
    );
    await admin.execute(
      `UPDATE business_daily_change_request
          SET expires_at = '2026-07-01 00:00:00', updated_at = '2026-07-01 00:00:00'
        WHERE request_id = ?`,
      [tampered.previewId],
    );
    const cleanupNow = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);
    const cleaned = await cleanupExpiredDailyDataCorrections({
      now: cleanupNow,
      connectionFactory,
    });
    assert.ok(cleaned.purgedItemCount >= 2);
    assert.ok(cleaned.purgedChangeSetCount >= 1);
    assert.ok(cleaned.deletedRequestCount >= 1);
    const [purgedSets] = await admin.execute(
      `SELECT reason, payload_purged_at FROM business_daily_change_set WHERE change_set_id = ?`,
      [partial.changeSetId],
    );
    assert.equal(purgedSets[0].reason, '修改原因已按30天保留策略清除');
    assert.ok(purgedSets[0].payload_purged_at);
    const [purgedItems] = await admin.execute(
      `SELECT before_json, after_json FROM business_daily_change_item WHERE change_set_id = ?`,
      [partial.changeSetId],
    );
    assert.equal(purgedItems.length, 2);
    assert.ok(purgedItems.every((row) => row.before_json === null && row.after_json === null));
    const [expiredPreview] = await admin.execute(
      `SELECT request_id FROM business_daily_change_request WHERE request_id = ?`,
      [tampered.previewId],
    );
    assert.equal(expiredPreview.length, 0);
    assert.deepEqual(await protectedHashes(), hashesBefore);
  } finally {
    try {
      await admin.execute(`DELETE FROM fact_revenue_monthly_override WHERE department_id = ?`, [ids.department]);
      for (const table of [
        'fact_revenue_daily',
        'fact_revenue_order',
        'fact_opening_account_daily',
        'fact_version_sales_daily',
        'fact_renewal_daily',
        'fact_delivery_order',
      ]) {
        if (factUids.size) {
          await admin.execute(
            `DELETE FROM ${table} WHERE record_uid IN (${[...factUids].map(() => '?').join(', ')})`,
            [...factUids],
          );
        }
      }
      if (actorUserId) await purgeTaggedJournals();
      for (const [dataset, state] of initialStates.entries()) {
        await admin.execute(
          `UPDATE business_daily_dataset_state
              SET generation = ?, last_change_set_id = ?
            WHERE dataset_key = ? AND authority_scope = 'business'`,
          [state.generation, state.lastChangeSetId, dataset],
        );
      }
      await admin.execute(`DELETE FROM dim_staff WHERE staff_id = ?`, [ids.staff]);
      if (specializedBatchId) {
        await admin.execute(`DELETE FROM import_batch WHERE batch_id = ?`, [specializedBatchId]);
      }
      await admin.execute(`DELETE FROM dim_product_version WHERE version_id = ?`, [ids.version]);
      await admin.execute(`DELETE FROM dim_channel WHERE channel_id = ?`, [ids.channel]);
      await admin.execute(`DELETE FROM dim_department WHERE department_id = ?`, [ids.department]);
    } finally {
      await admin.end();
    }
  }
});
