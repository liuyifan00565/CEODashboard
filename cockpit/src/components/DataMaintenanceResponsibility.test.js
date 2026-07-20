import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const maintenanceSource = readFileSync(new URL('./MaintenancePage.jsx', import.meta.url), 'utf8');
const customerSource = readFileSync(new URL('./CustomerWorkbookMaintenancePage.jsx', import.meta.url), 'utf8');

test('operational stock imports do not claim to create future expectations', () => {
  assert.match(customerSource, /存量事实导入/);
  assert.match(customerSource, /不会创建未来目标或经营预期/);
  assert.match(customerSource, /未来计划请在“目标与预期”维护/);
  assert.match(maintenanceSource, /按稳定业务编码导入已经发生的主记录、试用行为和人员归属/);
  assert.match(maintenanceSource, /不会创建未来目标或经营预期/);
});
