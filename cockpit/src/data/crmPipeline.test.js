import assert from 'node:assert/strict';
import test from 'node:test';

import { loadCrmPipeline } from './crmPipeline.js';

test('loadCrmPipeline requests the page-scoped endpoint', async () => {
  let calledUrl = '';
  const payload = await loadCrmPipeline({
    fetchImpl: async (url) => {
      calledUrl = url;
      return { ok: true, json: async () => ({ kpis: { activeLeads: 3 } }) };
    },
  });
  assert.equal(calledUrl, '/api/crm-pipeline');
  assert.equal(payload.kpis.activeLeads, 3);
});
