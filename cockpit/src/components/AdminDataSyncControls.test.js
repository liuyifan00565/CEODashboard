import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const pageSource = readFileSync(new URL('./AdminDataPage.jsx', import.meta.url), 'utf8');
const cssSource = readFileSync(new URL('./AdminSystem.css', import.meta.url), 'utf8');

test('presents the deploy-time boundary between API-rebuildable and packaged data', () => {
  assert.match(pageSource, /部署后从外部 API 重建/);
  assert.match(pageSource, /可部署后同步/);
  assert.match(pageSource, /必须随恢复包保留/);
  assert.match(pageSource, /售前生命周期和历史转化日期/);
  assert.match(pageSource, /CRM 的 23 类授权对象同步后刷新 2026 年 8 月起的回款与目标/);
  assert.match(pageSource, /全部经营回款与订单/);
});

test('labels the combined platform job by its full scope and does not add a duplicate conversion request', () => {
  assert.match(pageSource, /积分、客户与转化同步/);
  assert.match(pageSource, /同步积分与客户平台/);
  assert.match(pageSource, /authAwareFetch\('\/api\/compute-sync'/);
  assert.match(pageSource, /账号日级与等级快照、开户衍生数据、试用转正式识别/);
  assert.doesNotMatch(pageSource, /authAwareFetch\('\/api\/current-customer-sync'/);
});

test('refreshes all dashboards and reports a partial platform failure honestly', () => {
  assert.match(pageSource, /await onComputeSyncComplete\?\.\(\);[\s\S]*?onDataChanged\?\.\(\);/);
  assert.match(pageSource, /if \(body\?\.platformAccountError\)/);
  assert.match(pageSource, /setSyncStatus\('partial'\)/);
  assert.match(pageSource, /平台账号、客户快照与转化识别失败/);
  assert.match(pageSource, /body\?\.currentCustomerDeals\?\.detected/);
  assert.match(cssSource, /\.adm-message--partial\s*\{[\s\S]*?var\(--semantic-warning\)/);
});

test('places the existing CRM sync control in all-data management', () => {
  assert.match(pageSource, /import CrmSyncControl from '\.\/CrmSyncControl';/);
  assert.match(pageSource, /<CrmSyncControl[\s\S]*?completedRunIds=\{completedCrmSyncRunIdsRef\.current\}/);
  assert.match(pageSource, /onCompleted=\{\(\) => onDataChanged\?\.\(\)\}/);
});

test('uses existing theme tokens and collapses the data boundary on small screens', () => {
  const boundaryCss = cssSource.match(/\.adm-message--partial\s*\{[\s\S]*?\.adm-table-shell\s*\{/)?.[0] ?? '';
  for (const token of ['--semantic-warning', '--line', '--glass-cell', '--txt', '--muted']) {
    assert.match(boundaryCss, new RegExp(`var\\(${token}\\)`));
  }
  assert.doesNotMatch(boundaryCss, /#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(boundaryCss, /gradient\(/i);
  assert.match(cssSource, /@media \(max-width: 760px\)[\s\S]*?\.adm-data-boundary\s*\{[\s\S]*?grid-template-columns:\s*1fr/);
});
