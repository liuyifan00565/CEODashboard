import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const maintenanceSource = readFileSync(new URL('./MaintenancePage.jsx', import.meta.url), 'utf8');
const customerSource = readFileSync(new URL('./CustomerWorkbookMaintenancePage.jsx', import.meta.url), 'utf8');

test('operational stock imports do not claim to create future expectations', () => {
  assert.match(customerSource, /客户事实工作簿/);
  assert.match(customerSource, /按客户名称维护/);
  assert.match(customerSource, /请使用“售前试用生命周期”/);
  assert.match(customerSource, /不会创建未来目标或经营预期/);
  assert.match(customerSource, /未来计划请在“目标与预期”维护/);
  // 去编码：售前导入按客户名称定位，试用编码由系统自动生成。
  assert.match(maintenanceSource, /按客户名称导入已经发生的主记录、试用行为和人员归属/);
  assert.match(maintenanceSource, /试用编码由系统自动生成维护/);
  assert.match(maintenanceSource, /请使用“客户业务工作簿”/);
  assert.match(maintenanceSource, /不会创建未来目标或经营预期/);
});
