import assert from 'node:assert/strict';
import test from 'node:test';

import { persistMayTrialDetails } from './importMayTrialDetails.js';

test('empty May trial import is rejected before lock or transaction', async () => {
  let touched = false;
  const connection = {
    async execute() { touched = true; throw new Error('database must not be touched'); },
    async beginTransaction() { touched = true; },
  };
  await assert.rejects(
    persistMayTrialDetails(connection, []),
    (error) => error.code === 'EMPTY_MAY_TRIAL_IMPORT' && error.statusCode === 400,
  );
  assert.equal(touched, false);
});
