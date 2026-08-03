import assert from 'node:assert/strict';
import test from 'node:test';

import { buildCrmPipelineSnapshot } from './crmPipeline.js';

function row(object, id, payload, extra = {}) {
  return {
    object_api_name: object,
    record_id: id,
    name: payload.name,
    owner_name: null,
    own_department_id: null,
    life_status: payload.life_status,
    crm_created_at: '2026-07-10 09:00:00',
    crm_modified_at: '2026-08-03 09:00:00',
    synced_at: '2026-08-03 10:00:00',
    source_absent_at: null,
    payload,
    ...extra,
  };
}

test('buildCrmPipelineSnapshot keeps missing opportunity amounts unknown', () => {
  const snapshot = buildCrmPipelineSnapshot([
    row('AccountObj', 'account-1', { name: '客户甲', life_status: 'normal' }),
    row('LeadsObj', 'lead-1', {
      name: '线索甲', life_status: 'normal', biz_status: 'un_processed', source: '11',
      owner__r: { name: '销售甲' }, data_own_department__r: { deptName: '线上销售部' },
    }),
    row('NewOpportunityObj', 'opp-1', {
      name: '商机甲', life_status: 'normal', sales_stage: '3', sales_status: '1',
      amount: '', probability: '60', account_id: 'account-1', owner__r: { name: '销售甲' },
    }),
    row('NewOpportunityObj', 'opp-2', {
      name: '商机乙', life_status: 'normal', sales_stage: '5', sales_status: '1',
      amount: '39800', probability: '90', owner__r: { name: '销售乙' },
    }),
    row('LeadsObj', 'absent', { name: '已移除', life_status: 'normal', biz_status: 'processed', source: '2' }, {
      source_absent_at: '2026-08-03 10:00:00',
    }),
  ]);

  assert.deepEqual(snapshot.kpis, {
    activeLeads: 1,
    pendingLeads: 1,
    activeOpportunities: 2,
    wonOpportunities: 0,
    knownPipelineAmount: 39800,
  });
  assert.deepEqual(snapshot.coverage, {
    firstCreatedAt: '2026-07-10 09:00:00',
    lastCreatedAt: '2026-07-10 09:00:00',
    amountKnown: 1,
    amountEligible: 2,
  });
  assert.equal(snapshot.opportunities[0].amount, null);
  assert.equal(snapshot.opportunities[0].customerName, '客户甲');
  assert.equal(snapshot.leads[0].owner, '销售甲');
  assert.equal(snapshot.leads[0].sourceLabel, '福客官网');
});
