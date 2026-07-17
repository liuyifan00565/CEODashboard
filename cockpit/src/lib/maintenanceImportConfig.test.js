import assert from 'node:assert/strict';
import test from 'node:test';

import { getImportConfig } from './maintenanceImportConfig.js';

test('registers three presale import sheets with stable natural keys', () => {
  const main = getImportConfig('presale-trial-maintenance');
  const behavior = getImportConfig('presale-trial-behavior-import');
  const assignment = getImportConfig('presale-trial-assignment-import');

  assert.deepEqual(main.uniqueKey, ['trial_code']);
  assert.deepEqual(behavior.uniqueKey, ['trial_code', 'behavior_type', 'behavior_at']);
  assert.deepEqual(assignment.uniqueKey, ['trial_code', 'staff_code', 'assigned_at']);
  assert.equal(main.sheetName, '试用主记录');
  assert.equal(behavior.sheetName, '试用行为');
  assert.equal(assignment.sheetName, '人员归属');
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
