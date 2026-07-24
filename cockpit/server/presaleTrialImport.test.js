import assert from 'node:assert/strict';
import test from 'node:test';

import { persistImport, persistImportBatch } from './maintenanceImport.js';
import {
  persistPresaleAssignments,
  persistPresaleBehaviors,
  persistPresaleTrials,
} from './presaleTrialImport.js';

function makeConnection({
  trial = null,
  overlap = false,
  dimensionEnabled = 1,
  failMainInsert = false,
  customerRows = [],
  customerAliasRows = [],
} = {}) {
  const calls = [];
  const connection = {
    calls,
    async beginTransaction() { calls.push({ kind: 'begin' }); },
    async commit() { calls.push({ kind: 'commit' }); },
    async rollback() { calls.push({ kind: 'rollback' }); },
    async end() { calls.push({ kind: 'end' }); },
    async execute(sql, params = []) {
      const normalized = String(sql).replace(/\s+/g, ' ').trim();
      calls.push({ kind: 'sql', sql: normalized, params });
      if (normalized.includes('GET_LOCK')) return [[{ acquired: 1 }]];
      if (normalized.includes('RELEASE_LOCK')) return [[{ released: 1 }]];
      if (normalized.includes('FROM dim_channel')) return [[{ channel_id: 4, channel_key: 'east', channel_name: '华东线下', is_enabled: dimensionEnabled }]];
      if (normalized.includes('FROM dim_staff')) return [[{ staff_id: 9, staff_code: 'DEL-9', staff_name: '陈晨', is_delivery: 1, is_enabled: dimensionEnabled }]];
      if (normalized.includes('FROM dim_product_version')) return [[{ version_id: 2, version_key: 'qihang', version_name: '启航版', is_enabled: dimensionEnabled }]];
      if (normalized.includes('FROM dim_customer_alias') && !normalized.includes('FROM fact_presale_trial')) {
        return [customerAliasRows.filter((row) => row.normalized_name === params[0])];
      }
      if (normalized.includes('FROM dim_customer') && normalized.includes('WHERE customer_code = ?')) {
        return [customerRows.filter((row) => row.customer_code === params[0])];
      }
      if (normalized.includes('FROM dim_customer') && normalized.includes('WHERE normalized_name = ?')) {
        return [customerRows.filter((row) => row.normalized_name === params[0])];
      }
      if (normalized.includes('FROM fact_presale_trial_assignment') && normalized.includes('assignment_id')) {
        return [overlap ? [{ assignment_id: 99 }] : []];
      }
      // 行为/归属：按客户名称 JOIN 定位试用。
      if (normalized.includes('FROM fact_presale_trial t') && normalized.includes('JOIN dim_customer')) {
        return [trial ? [{ ...trial }] : []];
      }
      // 主记录幂等锚点：同客户 + 同试用开始日期。
      if (normalized.includes('FROM fact_presale_trial') && normalized.includes('customer_id = ? AND trial_start_date = ?')) {
        return [trial ? [{ ...trial }] : []];
      }
      if (failMainInsert && normalized.includes('INSERT INTO fact_presale_trial')) {
        const error = new Error('simulated database failure');
        error.code = 'ER_SIMULATED';
        throw error;
      }
      return [{ affectedRows: 1, insertId: 1 }];
    },
  };
  return connection;
}

// 去编码模板：只填业务名称，试用/客户编码由系统自动生成。
const activeTrialRow = {
  customer_name: '真实客户',
  channel_name: '华东线下',
  config_owner_name: '陈晨',
  expected_version_name: '启航版',
  expected_price_wan: 1.68,
  trial_start_date: '2026-07-01',
  base_expiry_date: '2026-07-31',
  first_login_at: '2026-07-01 09:00:00',
  status: 'active',
};

test('presale main import upserts by customer+start date with an auto-generated trial code', async () => {
  const connection = makeConnection();
  const result = await persistPresaleTrials(connection, [activeTrialRow], {
    operationalCutoff: '2026-07-20',
  });
  const insert = connection.calls.find((call) => call.sql?.includes('INSERT INTO fact_presale_trial'));

  assert.deepEqual(result, { written: 1, skipped: 0, errors: [] });
  assert.match(insert.sql, /ON CONFLICT \(trial_code\) DO UPDATE SET/);
  assert.match(insert.sql, /data_origin = 'maintenance_import'/);
  assert.match(insert.sql, /current_expiry_date = EXCLUDED\.base_expiry_date \+ \(fact_presale_trial\.total_extension_days \* INTERVAL '1 day'\)/);
  assert.match(insert.sql, /customer_id/);
  // 试用编码由系统按 customer_id|开始日期 稳定生成，不再来自模板。
  assert.match(String(insert.params[0]), /^trial-[0-9a-f]{24}$/);
  assert.equal(insert.params[3], 1);
  assert.equal(insert.params[9], 16800);
});

test('presale main import reuses the existing trial code for the same customer and start date', async () => {
  const connection = makeConnection({
    customerRows: [{ customer_id: 41, customer_code: 'C-41', normalized_name: '真实客户' }],
    trial: { trial_id: 7, trial_code: 'PT-EXISTING', data_origin: 'maintenance_import' },
  });
  const result = await persistPresaleTrials(connection, [activeTrialRow]);
  const insert = connection.calls.find((call) => call.sql?.includes('INSERT INTO fact_presale_trial'));

  assert.deepEqual(result, { written: 1, skipped: 0, errors: [] });
  assert.equal(insert.params[0], 'PT-EXISTING');
  assert.equal(insert.params[3], 41);
});

test('presale customer identity matches by unique exact name or creates a new customer', async () => {
  const uniqueConnection = makeConnection({
    customerRows: [{ customer_id: 52, customer_code: 'C-STABLE', normalized_name: '真实客户' }],
  });
  const uniqueResult = await persistPresaleTrials(uniqueConnection, [activeTrialRow]);
  const uniqueInsert = uniqueConnection.calls.find((call) => call.sql?.includes('INSERT INTO fact_presale_trial'));
  assert.equal(uniqueResult.written, 1);
  assert.equal(uniqueInsert.params[3], 52);

  const ambiguousConnection = makeConnection({
    customerRows: [
      { customer_id: 61, customer_code: 'C-61', normalized_name: '真实客户' },
      { customer_id: 62, customer_code: 'C-62', normalized_name: '真实客户' },
    ],
  });
  const ambiguousResult = await persistPresaleTrials(ambiguousConnection, [activeTrialRow]);
  assert.equal(ambiguousResult.written, 0);
  assert.match(ambiguousResult.errors[0].message, /无法唯一精确匹配/);

  const accentConnection = makeConnection({
    customerRows: [{ customer_id: 71, customer_code: 'C-CAFE-ACCENT', normalized_name: 'café' }],
  });
  const accentResult = await persistPresaleTrials(accentConnection, [{
    ...activeTrialRow,
    customer_name: 'Cafe',
  }]);
  const newCustomerInsert = accentConnection.calls.find((call) => call.sql?.includes('INSERT INTO dim_customer ('));
  assert.equal(accentResult.written, 1);
  assert.ok(newCustomerInsert, 'Cafe must not reuse the binary-distinct Café identity');
});

test('presale lifecycle import accepts D0 facts and a future base/current expiry plan', async () => {
  const connection = makeConnection();
  const result = await persistPresaleTrials(connection, [{
    ...activeTrialRow,
    account_opened_date: '2026-07-20',
    trial_start_date: '2026-07-20',
    first_login_at: '2026-07-20 23:59:59',
    base_expiry_date: '2026-08-31',
  }], { operationalCutoff: '2026-07-20' });
  const insert = connection.calls.find((call) => call.sql?.includes('INSERT INTO fact_presale_trial'));

  assert.deepEqual(result, { written: 1, skipped: 0, errors: [] });
  assert.equal(insert.params[10], '2026-07-20');
  assert.deepEqual(insert.params.slice(11, 13), ['2026-08-31', '2026-08-31']);
  assert.match(insert.sql, /current_expiry_date = EXCLUDED\.base_expiry_date \+ \(fact_presale_trial\.total_extension_days \* INTERVAL '1 day'\)/);
});

test('maintenance framework rejects every future presale actual field before opening a connection', async (t) => {
  const cutoff = '2026-07-20';
  const lifecycleFields = [
    'account_opened_date',
    'trial_start_date',
    'first_login_at',
    'initialization_completed_at',
    'product_sync_completed_at',
    'script_supplement_completed_at',
    'trial_completed_at',
    'deal_at',
    'cancelled_at',
    'lost_at',
  ];
  const cases = [
    ...lifecycleFields.map((field) => ({
      name: `lifecycle ${field}`,
      pageKey: 'presale-trial-maintenance',
      field,
      rows: [{
        ...activeTrialRow,
        [field]: field.endsWith('_date') ? '2026-07-21' : '2026-07-21 00:00:00',
      }],
      options: {},
    })),
    {
      name: 'behavior behavior_at',
      pageKey: 'presale-trial-behavior-import',
      field: 'behavior_at',
      rows: [{ customer_name: '真实客户', behavior_type: 'trial_usage', behavior_at: '2026-07-21 00:00:00' }],
      options: {},
    },
    {
      name: 'assignment assigned_at',
      pageKey: 'presale-trial-assignment-import',
      field: 'assigned_at',
      rows: [{ customer_name: '真实客户', staff_name: '陈晨', assigned_at: '2026-07-21 00:00:00' }],
      options: { actor: '认证管理员' },
    },
    {
      name: 'assignment ended_at',
      pageKey: 'presale-trial-assignment-import',
      field: 'ended_at',
      rows: [{
        customer_name: '真实客户',
        staff_name: '陈晨',
        assigned_at: '2026-07-20 00:00:00',
        ended_at: '2026-07-21 00:00:00',
      }],
      options: { actor: '认证管理员' },
    },
  ];

  for (const item of cases) {
    await t.test(item.name, async () => {
      let connectionRequested = false;
      const result = await persistImport(item.pageKey, item.rows, {
        ...item.options,
        operationalCutoff: cutoff,
      }, {
        createConnection: async () => {
          connectionRequested = true;
          return makeConnection();
        },
      });

      assert.equal(result.failed, true);
      assert.equal(result.statusCode, 400);
      assert.equal(result.errors[0]?.code, 'FACT_DATE_AFTER_OPERATIONAL_CUTOFF');
      assert.equal(result.errors[0]?.field, item.field);
      assert.equal(connectionRequested, false);
    });
  }
});

test('maintenance framework fails closed on an explicitly invalid cutoff before opening a connection', async () => {
  let connectionRequested = false;
  await assert.rejects(
    persistImport('presale-trial-maintenance', [activeTrialRow], {
      operationalCutoff: '',
    }, {
      createConnection: async () => {
        connectionRequested = true;
        return makeConnection();
      },
    }),
    /operationalCutoff 必须是有效的 YYYY-MM-DD 日期/,
  );
  assert.equal(connectionRequested, false);
});

test('multi-sheet future facts fail the whole batch before connection while preserving result indexes', async () => {
  let connectionRequested = false;
  const results = await persistImportBatch([
    {
      index: 2,
      pageKey: 'presale-trial-assignment-import',
      validated: { acceptedRows: [] },
    },
    {
      index: 1,
      pageKey: 'presale-trial-behavior-import',
      validated: { acceptedRows: [{
        customer_name: '真实客户',
        behavior_type: 'trial_usage',
        behavior_at: '2026-07-21 00:00:00',
      }] },
    },
    {
      index: 0,
      pageKey: 'presale-trial-maintenance',
      validated: { acceptedRows: [activeTrialRow] },
    },
  ], { operationalCutoff: '2026-07-20', actor: '认证管理员' }, {
    createConnection: async () => {
      connectionRequested = true;
      return makeConnection();
    },
  });

  assert.equal(connectionRequested, false);
  assert.deepEqual(results.map((item) => item.index), [0, 1, 2]);
  assert.ok(results.every((item) => item.persist.failed && item.persist.statusCode === 400));
  assert.ok(results.every((item) => item.persist.written === 0));
  assert.deepEqual(Object.keys(results[0].persist), [
    'failed',
    'statusCode',
    'dryRun',
    'written',
    'skipped',
    'createdStaff',
    'pendingNewStaff',
    'errors',
    'note',
  ]);
  assert.equal(results[1].persist.errors[0]?.field, 'behavior_at');
  assert.match(results[0].persist.errors[0]?.message, /整批未写入/);
  assert.match(results[2].persist.errors[0]?.message, /整批未写入/);
});

test('presale main import refuses to overwrite local_seed', async () => {
  const connection = makeConnection({
    trial: { trial_id: 1, trial_code: 'PT-BIZ-001', trial_start_date: '2026-07-01', data_origin: 'local_seed' },
  });
  const result = await persistPresaleTrials(connection, [activeTrialRow]);

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /禁止.*本地种子/);
  assert.equal(connection.calls.some((call) => call.sql?.includes('INSERT INTO fact_presale_trial')), false);
});

test('presale main import rejects disabled business dimension names', async () => {
  const connection = makeConnection({ dimensionEnabled: 0 });
  const result = await persistPresaleTrials(connection, [activeTrialRow]);

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /渠道不存在或已停用/);
});

test('presale behavior import resolves the trial by customer name and keeps its idempotency key', async () => {
  const connection = makeConnection({
    trial: { trial_id: 7, trial_code: 'PT-BIZ-001', trial_start_date: '2026-07-01', data_origin: 'business', channel_id: 4 },
  });
  const result = await persistPresaleBehaviors(connection, [{
    customer_name: '真实客户', behavior_type: 'trial_usage', behavior_at: '2026-07-02 10:00:00', source: 'crm',
  }]);
  const insert = connection.calls.find((call) => call.sql?.includes('INSERT INTO fact_presale_trial_behavior'));

  assert.equal(result.written, 1);
  assert.match(insert.sql, /ON CONFLICT \(trial_id, behavior_type, behavior_at\) DO UPDATE SET source = EXCLUDED\.source/);
  assert.deepEqual(insert.params, [7, 'trial_usage', '2026-07-02 10:00:00', 'crm']);
});

test('presale behavior import rejects a customer without any trial', async () => {
  const connection = makeConnection();
  const result = await persistPresaleBehaviors(connection, [{
    customer_name: '查无此客户', behavior_type: 'trial_usage', behavior_at: '2026-07-02 10:00:00',
  }]);
  assert.equal(result.written, 0);
  assert.match(result.errors[0].message, /没有试用记录/);
});

test('presale assignment import follows the trial channel, rejects overlaps and writes authenticated actor', async () => {
  const trial = { trial_id: 7, trial_code: 'PT-BIZ-001', trial_start_date: '2026-07-01', data_origin: 'business', channel_id: 4 };
  const validConnection = makeConnection({ trial });
  const valid = await persistPresaleAssignments(validConnection, [{
    customer_name: '真实客户', staff_name: '陈晨', assigned_at: '2026-07-02 09:00:00',
  }], { actor: '认证管理员' });
  const insert = validConnection.calls.find((call) => call.sql?.includes('INSERT INTO fact_presale_trial_assignment'));

  assert.equal(valid.written, 1);
  // 归属渠道自动跟随试用主记录（channel_id=4），模板不再填渠道。
  assert.equal(insert.params[1], 4);
  assert.equal(insert.params.at(-1), '认证管理员');
  assert.ok(validConnection.calls.some((call) => call.sql?.includes('UPDATE fact_presale_trial')));

  const overlapConnection = makeConnection({ trial, overlap: true });
  const rejected = await persistPresaleAssignments(overlapConnection, [{
    customer_name: '真实客户', staff_name: '陈晨', assigned_at: '2026-07-02 09:00:00',
  }], { actor: '认证管理员' });
  assert.equal(rejected.written, 0);
  assert.match(rejected.errors[0].message, /重叠/);
});

test('maintenance framework wraps presale import in begin/commit transaction', async () => {
  const connection = makeConnection();
  const result = await persistImport('presale-trial-maintenance', [activeTrialRow], {}, {
    createConnection: async () => connection,
  });

  assert.equal(result.written, 1);
  assert.deepEqual(connection.calls.filter((call) => call.kind !== 'sql').map((call) => call.kind), ['begin', 'commit', 'end']);
});

test('multi-sheet presale import rolls the main sheet back when a dependent sheet fails', async () => {
  const connection = makeConnection();
  const validated = { acceptedRows: [activeTrialRow] };
  const results = await persistImportBatch([
    { index: 1, pageKey: 'presale-trial-assignment-import', validated: { acceptedRows: [] } },
    { index: 0, pageKey: 'presale-trial-maintenance', validated },
  ], {}, { createConnection: async () => connection });

  assert.deepEqual(connection.calls.filter((call) => call.kind !== 'sql').map((call) => call.kind), ['begin', 'rollback', 'end']);
  assert.equal(results.length, 2);
  assert.ok(results.every((item) => item.persist.written === 0));
  assert.ok(results.every((item) => item.persist.errors[0].message.includes('整批写库失败已回滚')));
  const mainInsertIndex = connection.calls.findIndex((call) => call.sql?.includes('INSERT INTO fact_presale_trial'));
  const assignmentDimensionIndex = connection.calls.findLastIndex((call) => call.sql?.includes('FROM dim_staff'));
  assert.ok(mainInsertIndex >= 0 && assignmentDimensionIndex > mainInsertIndex, '主表必须先于依赖表写入');
});

test('presale database execution errors escape row validation and roll back the transaction', async () => {
  const connection = makeConnection({ failMainInsert: true });
  const result = await persistImport('presale-trial-maintenance', [activeTrialRow], {}, {
    createConnection: async () => connection,
  });

  assert.equal(result.failed, true);
  assert.equal(result.statusCode, 500);
  assert.equal(result.written, 0);
  assert.deepEqual(connection.calls.filter((call) => call.kind !== 'sql').map((call) => call.kind), ['begin', 'rollback', 'end']);
});
