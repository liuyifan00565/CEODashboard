import assert from 'node:assert/strict';
import test from 'node:test';

import { getImportConfig } from './maintenanceImportConfig.js';

test('registers three presale import sheets keyed by business names instead of codes', () => {
  const main = getImportConfig('presale-trial-maintenance');
  const behavior = getImportConfig('presale-trial-behavior-import');
  const assignment = getImportConfig('presale-trial-assignment-import');

  // 去编码：自然键改为业务名称；试用/客户编码由系统自动生成维护。
  assert.deepEqual(main.uniqueKey, ['customer_name', 'trial_start_date']);
  assert.deepEqual(behavior.uniqueKey, ['customer_name', 'behavior_type', 'behavior_at']);
  assert.deepEqual(assignment.uniqueKey, ['customer_name', 'staff_name', 'assigned_at']);
  assert.equal(main.sheetName, '试用主记录');
  assert.equal(behavior.sheetName, '试用行为');
  assert.equal(assignment.sheetName, '人员归属');
  // 模板不再出现任何编码列。
  const fields = [...main.columns, ...behavior.columns, ...assignment.columns].map((column) => column.field);
  for (const banned of ['trial_code', 'customer_code', 'channel_key', 'staff_code', 'config_owner_staff_code', 'expected_version_key', 'purchased_version_key']) {
    assert.ok(!fields.includes(banned), `模板不应再要求编码列：${banned}`);
  }
});

test('presale templates never expose seed origin or audit actor as client fields', () => {
  const fields = [
    ...getImportConfig('presale-trial-maintenance').columns,
    ...getImportConfig('presale-trial-behavior-import').columns,
    ...getImportConfig('presale-trial-assignment-import').columns,
  ].map((column) => column.field);

  assert.equal(fields.includes('data_origin'), false);
  assert.equal(fields.includes('created_by'), false);
  assert.equal(fields.includes('actor'), false);
});
