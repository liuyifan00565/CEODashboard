import assert from 'node:assert/strict';
import test from 'node:test';

import { persistImport, persistImportBatch } from './maintenanceImport.js';
import {
  persistPresaleAssignments,
  persistPresaleBehaviors,
  persistPresaleTrials,
} from './presaleTrialImport.js';

function makeConnection({ trial = null, overlap = false, dimensionEnabled = 1, failMainInsert = false } = {}) {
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
      if (normalized.includes('FROM dim_channel')) return [[{ channel_id: 4, channel_key: 'east', is_enabled: dimensionEnabled }]];
      if (normalized.includes('FROM dim_staff')) return [[{ staff_id: 9, staff_code: 'DEL-9', is_delivery: 1, is_enabled: dimensionEnabled }]];
      if (normalized.includes('FROM dim_product_version')) return [[{ version_id: 2, version_key: 'qihang', is_enabled: dimensionEnabled }]];
      if (normalized.includes('FROM fact_presale_trial_assignment') && normalized.includes('assignment_id')) {
        return [overlap ? [{ assignment_id: 99 }] : []];
      }
      if (normalized.includes('FROM fact_presale_trial') && normalized.includes('trial_code = ?')) {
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

const activeTrialRow = {
  trial_code: 'PT-BIZ-001',
  customer_code: 'C-BIZ-001',
  customer_name: '真实客户',
  channel_key: 'east',
  config_owner_staff_code: 'DEL-9',
  expected_version_key: 'qihang',
  expected_price_wan: 1.68,
  trial_start_date: '2026-07-01',
  base_expiry_date: '2026-07-31',
  first_login_at: '2026-07-01 09:00:00',
  status: 'active',
};

test('presale main import upserts by trial_code and fixes origin to maintenance_import', async () => {
  const connection = makeConnection();
  const result = await persistPresaleTrials(connection, [activeTrialRow]);
  const insert = connection.calls.find((call) => call.sql?.includes('INSERT INTO fact_presale_trial'));

  assert.deepEqual(result, { written: 1, skipped: 0, errors: [] });
  assert.match(insert.sql, /ON DUPLICATE KEY UPDATE/);
  assert.match(insert.sql, /data_origin = 'maintenance_import'/);
  assert.match(insert.sql, /current_expiry_date = DATE_ADD/);
  assert.equal(insert.params[0], 'PT-BIZ-001');
  assert.equal(insert.params[8], 16800);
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

test('presale main import rejects disabled business dimension codes', async () => {
  const connection = makeConnection({ dimensionEnabled: 0 });
  const result = await persistPresaleTrials(connection, [activeTrialRow]);

  assert.equal(result.written, 0);
  assert.equal(result.skipped, 1);
  assert.match(result.errors[0].message, /渠道编码不存在或已停用/);
});

test('presale behavior import validates trial code and uses its natural idempotency key', async () => {
  const connection = makeConnection({
    trial: { trial_id: 7, trial_code: 'PT-BIZ-001', trial_start_date: '2026-07-01', data_origin: 'business' },
  });
  const result = await persistPresaleBehaviors(connection, [{
    trial_code: 'PT-BIZ-001', behavior_type: 'trial_usage', behavior_at: '2026-07-02 10:00:00', source: 'crm',
  }]);
  const insert = connection.calls.find((call) => call.sql?.includes('INSERT INTO fact_presale_trial_behavior'));

  assert.equal(result.written, 1);
  assert.match(insert.sql, /ON DUPLICATE KEY UPDATE source/);
  assert.deepEqual(insert.params, [7, 'trial_usage', '2026-07-02 10:00:00', 'crm']);
});

test('presale assignment import rejects overlaps and writes authenticated actor', async () => {
  const trial = { trial_id: 7, trial_code: 'PT-BIZ-001', trial_start_date: '2026-07-01', data_origin: 'business' };
  const validConnection = makeConnection({ trial });
  const valid = await persistPresaleAssignments(validConnection, [{
    trial_code: 'PT-BIZ-001', channel_key: 'east', staff_code: 'DEL-9', assigned_at: '2026-07-02 09:00:00',
  }], { actor: '认证管理员' });
  const insert = validConnection.calls.find((call) => call.sql?.includes('INSERT INTO fact_presale_trial_assignment'));

  assert.equal(valid.written, 1);
  assert.equal(insert.params.at(-1), '认证管理员');
  assert.ok(validConnection.calls.some((call) => call.sql?.includes('UPDATE fact_presale_trial')));

  const overlapConnection = makeConnection({ trial, overlap: true });
  const rejected = await persistPresaleAssignments(overlapConnection, [{
    trial_code: 'PT-BIZ-001', channel_key: 'east', staff_code: 'DEL-9', assigned_at: '2026-07-02 09:00:00',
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
