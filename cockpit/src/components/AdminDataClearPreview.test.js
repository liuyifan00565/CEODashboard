import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const pageSource = readFileSync(new URL('./AdminDataPage.jsx', import.meta.url), 'utf8');
const adminDataSource = readFileSync(new URL('../../server/adminData.js', import.meta.url), 'utf8');
const serverSource = readFileSync(new URL('../../server.js', import.meta.url), 'utf8');
const viteSource = readFileSync(new URL('../../vite.config.js', import.meta.url), 'utf8');

test('loads and displays a permanent-clear impact preview before accepting confirmation', () => {
  assert.match(pageSource, /\/api\/admin\/data\/clear\/preview/);
  assert.match(pageSource, /未来组织目标/);
  assert.match(pageSource, /未来交付目标/);
  assert.match(pageSource, /待失效修正批次/);
  assert.match(pageSource, /明确保留/);
  assert.match(pageSource, /clearPreviewStatus !== 'ready'/);
  assert.match(pageSource, /previewToken: clearPreview\.previewToken/);
  assert.match(pageSource, /authAwareFetch\('\/api\/admin\/data\/clear\/preview',[\s\S]*?cache: 'no-store'/);
  assert.match(pageSource, /CLEAR_PREVIEW_STALE[\s\S]*?setClearPassword\(''\)[\s\S]*?setClearPhrase\(''\)/);
  assert.match(adminDataSource, /clearPreviewToken\(\{ actorUserId,/);
  assert.match(adminDataSource, /actorUserId: String\(actorUserId\)/);
  assert.match(adminDataSource, /setHeader\('Cache-Control', 'no-store'\)/);
  assert.match(adminDataSource, /previewClearAdminData\(\{ actorUserId: req\.user\.id \}\)/);
});

test('wires the read-only clear preview through the super-admin clear-data guard', () => {
  for (const source of [serverSource, viteSource]) {
    assert.match(source, /\/api\/admin\/data\/clear\/preview/);
    assert.match(source, /handleAdminDataClearPreviewRequest/);
    assert.match(source, /requireClearDataAccess/);
  }
});
