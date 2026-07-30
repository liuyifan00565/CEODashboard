import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const maintenanceSource = readFileSync(new URL('./MaintenancePage.jsx', import.meta.url), 'utf8');

test('operational stock imports do not claim to create future expectations', () => {
  // 去编码：售前导入按客户名称定位，试用编码由系统自动生成。
  assert.match(maintenanceSource, /按客户名称导入已经发生的主记录、试用行为和人员归属/);
  assert.match(maintenanceSource, /试用编码由系统自动生成维护/);
  // 「客户数据导入」页已下线，回款/试用转正/退款改走全量数据管理的完整工作簿。
  assert.doesNotMatch(maintenanceSource, /客户数据导入/);
  assert.match(maintenanceSource, /请在“全量数据管理”按完整工作簿导入/);
  assert.match(maintenanceSource, /不会创建未来目标或经营预期/);
});
