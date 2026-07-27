import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const serverSource = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const viteSource = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');

test('mounts guarded CRM sync routes in production and Vite', () => {
  for (const source of [serverSource, viteSource]) {
    assert.match(source, /import\s*{[^}]*\bhandleCrmSyncStartRequest\b[^}]*}\s*from '\.\/server\/crmSyncApi\.js'/);
    assert.match(source, /import\s*{[^}]*\bhandleCrmSyncStatusRequest\b[^}]*}\s*from '\.\/server\/crmSyncApi\.js'/);
    assert.match(source, /import\s*{[^}]*\brequireStrictSuperAdminMaintenanceWriteAccess\b[^}]*}\s*from '\.\/server\/auth\.js'/);
  }

  assert.match(
    serverSource,
    /url\.pathname === '\/api\/crm-sync' && req\.method === 'POST'[\s\S]*?requireStrictSuperAdminMaintenanceWriteAccess\(handleCrmSyncStartRequest\)/,
  );
  assert.match(
    serverSource,
    /url\.pathname === '\/api\/crm-sync\/status' && req\.method === 'GET'[\s\S]*?requireStrictSuperAdminMaintenanceWriteAccess\(handleCrmSyncStatusRequest\)/,
  );

  const viteStatusRoute = viteSource.indexOf("server.middlewares.use('/api/crm-sync/status'");
  const viteStartRoute = viteSource.indexOf("server.middlewares.use('/api/crm-sync'");
  assert.ok(viteStatusRoute >= 0, 'Vite registers the CRM sync status route');
  assert.ok(viteStartRoute >= 0, 'Vite registers the CRM sync start route');
  assert.ok(viteStatusRoute < viteStartRoute, 'Vite registers status before the prefix-matching start route');
  assert.match(
    viteSource,
    /server\.middlewares\.use\('\/api\/crm-sync\/status',[\s\S]*?req\.method !== 'GET'[\s\S]*?405[\s\S]*?requireStrictSuperAdminMaintenanceWriteAccess\(handleCrmSyncStatusRequest\)/,
  );
  assert.match(
    viteSource,
    /server\.middlewares\.use\('\/api\/crm-sync',[\s\S]*?req\.method !== 'POST'[\s\S]*?405[\s\S]*?requireStrictSuperAdminMaintenanceWriteAccess\(handleCrmSyncStartRequest\)/,
  );
});
