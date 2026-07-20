import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const serverSource = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const viteSource = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');

test('production and development servers expose daily correction behind the super-admin maintenance guard', () => {
  for (const source of [serverSource, viteSource]) {
    assert.match(source, /handleDailyDataCorrectionRequest/);
    assert.match(source, /\/api\/maintenance\/daily-data/);
    assert.match(source, /requireSuperAdminMaintenanceWriteAccess/);
  }
  assert.match(serverSource, /requireSuperAdminMaintenanceWriteAccess\(handleDailyDataCorrectionRequest\)/);
  assert.match(viteSource, /handler = handleDailyDataCorrectionRequest[\s\S]*?guard = requireSuperAdminMaintenanceWriteAccess/);
});

test('production and default Vite servers start the idempotent 30-day detail cleanup scheduler', () => {
  assert.match(serverSource, /startDailyDataCorrectionCleanupScheduler/);
  assert.match(serverSource, /startDailyDataCorrectionCleanupScheduler\(\);/);
  assert.match(viteSource, /startDailyDataCorrectionCleanupScheduler/);
  assert.match(viteSource, /startDailyDataCorrectionCleanupScheduler\(\)/);
  assert.match(viteSource, /httpServer\?\.once\('close', stopDailyDataCorrectionCleanupScheduler\)/);
});
