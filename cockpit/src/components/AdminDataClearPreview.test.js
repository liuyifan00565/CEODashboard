import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const pageSource = readFileSync(new URL('./AdminDataPage.jsx', import.meta.url), 'utf8');
const scopedPanelSource = readFileSync(new URL('./AdminDataClearPanel.jsx', import.meta.url), 'utf8');
const clearSchemaSource = readFileSync(new URL('../lib/adminDataClearSchema.js', import.meta.url), 'utf8');
const adminDataSource = readFileSync(new URL('../../server/adminData.js', import.meta.url), 'utf8');
const serverSource = readFileSync(new URL('../../server.js', import.meta.url), 'utf8');
const viteSource = readFileSync(new URL('../../vite.config.js', import.meta.url), 'utf8');

test('loads and displays a permanent-clear impact preview before accepting confirmation', () => {
  assert.match(pageSource, /\/api\/admin\/data\/clear-all\/preview/);
  assert.match(pageSource, /authAwareFetch\('\/api\/admin\/data\/clear-all'/);
  assert.match(pageSource, /未来组织目标/);
  assert.match(pageSource, /未来交付目标/);
  assert.match(pageSource, /待失效修正批次/);
  assert.match(pageSource, /明确保留/);
  assert.match(pageSource, /clearAllPreviewStatus !== 'ready'/);
  assert.match(pageSource, /previewToken: clearAllPreview\.previewToken/);
  assert.match(pageSource, /authAwareFetch\('\/api\/admin\/data\/clear-all\/preview',[\s\S]*?cache: 'no-store'/);
  assert.match(pageSource, /CLEAR_ALL_PREVIEW_STALE[\s\S]*?setClearAllPassword\(''\)[\s\S]*?setClearAllPhrase\(''\)/);
  assert.match(pageSource, /const CLEAR_ALL_CONFIRMATION = '清空全部业务数据'/);
  assert.match(pageSource, /id="admin-clear-all-title"/);
  assert.match(adminDataSource, /clearAllPreviewToken\(\{ actorUserId,/);
  assert.match(adminDataSource, /actorUserId: String\(actorUserId\)/);
  assert.match(adminDataSource, /setHeader\('Cache-Control', 'no-store'\)/);
  assert.match(adminDataSource, /previewClearAllAdminData\(\{ actorUserId: req\.user\.id \}\)/);
});

test('wires permanent clear-all preview and execution through the super-admin clear-data guard', () => {
  for (const source of [serverSource, viteSource]) {
    assert.match(source, /\/api\/admin\/data\/clear-all\/preview/);
    assert.match(source, /\/api\/admin\/data\/clear-all/);
    assert.match(source, /handleAdminDataClearAllPreviewRequest/);
    assert.match(source, /handleAdminDataClearAllRequest/);
    assert.match(source, /requireClearDataAccess/);
  }
});

test('keeps safer scoped clear separate and excludes all external compute data', () => {
  assert.match(pageSource, /<AdminDataClearPanel onDataChanged=\{onDataChanged\} \/>[\s\S]*?<details className="adm-danger-operations">/);
  assert.match(scopedPanelSource, /\/api\/admin\/data\/clear\/preview/);
  assert.match(scopedPanelSource, /authAwareFetch\('\/api\/admin\/data\/clear'/);
  assert.match(scopedPanelSource, /按范围清空业务数据/);
  assert.match(clearSchemaSource, /业务目标（不含算力）/);
  assert.doesNotMatch(clearSchemaSource, /key: 'compute'/);
  assert.match(scopedPanelSource, /外部同步算力事实及算力目标始终保留/);
  assert.match(scopedPanelSource, /previewToken: currentPreview\.previewToken/);
  assert.match(scopedPanelSource, /CLEAR_PREVIEW_STALE[\s\S]*?setPassword\(''\)[\s\S]*?setPhrase\(''\)/);
  assert.match(adminDataSource, /withScopedClearPreviewToken/);
  assert.doesNotMatch(pageSource, /一键清空/);
  assert.doesNotMatch(scopedPanelSource, /一键清空/);
});
