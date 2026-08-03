import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { MAINTENANCE_MENU } from '../data/mock.js';

const appSource = readFileSync(new URL('../App.jsx', import.meta.url), 'utf8');
const maintenanceSource = readFileSync(new URL('./MaintenancePage.jsx', import.meta.url), 'utf8');
const sidebarCss = readFileSync(new URL('./Sidebar.css', import.meta.url), 'utf8');

const costSource = maintenanceSource.match(
  /const CostMaintenancePage[\s\S]*?(?=const OrgMaintenancePage)/,
)?.[0] ?? '';
const orgSource = maintenanceSource.match(
  /const OrgMaintenancePage[\s\S]*?(?=const BusinessCategoryMaintenancePage)/,
)?.[0] ?? '';
const categorySource = maintenanceSource.match(
  /const BusinessCategoryMaintenancePage[\s\S]*?(?=const PAGE_RENDERERS)/,
)?.[0] ?? '';
const deliverySource = maintenanceSource.match(
  /const DeliveryMaintenancePage[\s\S]*?(?=function MaintenanceSideNav)/,
)?.[0] ?? '';

test('maintenance navigation stays flat without one-item micro sections', () => {
  // 维护侧栏扁平化：不再按"数据状态/主数据/计划/业务事实"细分小组，统一走 buildMaintenanceMenu 的"数据维护"兜底。
  assert.ok(MAINTENANCE_MENU.every((item) => item.section === undefined));
  assert.ok(MAINTENANCE_MENU.some((item) => item.key === 'org-maintenance'));
  assert.ok(MAINTENANCE_MENU.some((item) => item.key === 'channel-maintenance' && item.name === '业务大类维护'));
  assert.ok(MAINTENANCE_MENU.some((item) => item.key === 'delivery-maintenance'));
  // 客户概览页已于 2026-07-29 下线，客户数据导入页已于 2026-07-30 下线，维护台与主看板都不再有这两页。
  assert.ok(!MAINTENANCE_MENU.some((item) => item.key === 'customer-management'));
  assert.ok(!MAINTENANCE_MENU.some((item) => item.key === 'customer-workbook-maintenance'));
  assert.doesNotMatch(appSource, /CustomerWorkbookMaintenancePage/);
  assert.match(sidebarCss, /data-transition-key="maintenance"[\s\S]*?-webkit-line-clamp: 3/);
});

test('cost maintenance uses configured business categories', () => {
  assert.doesNotMatch(costSource, /addCostChannel|新增渠道|deleteCostChannel/);
  assert.match(costSource, /业务大类来自“业务大类维护”，名称和启用状态随维护结果更新/);
  // "收入调整"已更名"退款冲减"并转为只读事实（统一退款统计），成本页不再提供编辑。
  assert.doesNotMatch(costSource, /收入调整/);
  assert.match(costSource, /退款冲减 \{formatWanOrDash\(period\.refund\)\}/);
  assert.doesNotMatch(costSource, /'refund', e\.target\.value/);
  assert.match(maintenanceSource, /costType: 'delivery'/);
  assert.match(costSource, /channelRows\.every\(\(costRow\) => costRow\.periods\?\.\[monthKey\]\?\.laborConfigured\)/);
});

test('business category maintenance keeps categories editable without restoring channel sources', () => {
  assert.match(categorySource, /buildBusinessCategorySaveRows\(categories\)/);
  assert.match(categorySource, /新增大类/);
  assert.match(categorySource, /category\.name/);
  assert.match(categorySource, /category\.parentId/);
  assert.match(categorySource, /category\.enabled/);
  assert.match(categorySource, /稳定标识不可修改/);
  assert.doesNotMatch(categorySource, /sourceCode|sourceName|新增来源|渠道来源编码/);
});

test('organization maintenance edits master data and renders fact performance readonly', () => {
  // 人员/部门编码由系统自动维护：组织页不再展示编码列，也没有编码输入框。
  assert.doesNotMatch(orgSource, /人员编码/);
  assert.doesNotMatch(orgSource, /'staffCode', event\.target\.value/);
  assert.doesNotMatch(orgSource, /部门编码/);
  assert.match(orgSource, /isSales/);
  assert.match(orgSource, /isDelivery/);
  assert.match(orgSource, /isSuccess/);
  assert.match(orgSource, /业绩来自事实表，只读不可手改/);
  assert.match(orgSource, /salesRecoveredWan/);
  assert.match(orgSource, /deliveryValueWan/);
  assert.match(orgSource, /new-staff-/);
});

test('formal delivery maintenance uses only real table fields and the dedicated save envelope', () => {
  for (const field of [
    'deliveryId',
    'deliveryCode',
    'deliveryDate',
    'engineerId',
    'engineerName',
    'customerName',
    'orderValueWan',
    'knowledgebaseConfig',
    'yearMonth',
    'targetOrders',
  ]) {
    assert.match(deliverySource, new RegExp(field));
  }
  assert.match(maintenanceSource, /deliveryTargetId/);
  assert.match(deliverySource, /touchedOrderIdsRef[\s\S]*?orders\.filter/);
  assert.match(deliverySource, /touchedTargetIdsRef[\s\S]*?targets\.filter/);
  assert.doesNotMatch(deliverySource, /deliveryStatus|projectName|remark|targetAmountWan|targetCount/);
  assert.match(maintenanceSource, /page: 'delivery-maintenance',[\s\S]*?year,[\s\S]*?data: collected\?\.data \?\? \{ orders: \[\], targets: \[\] \}/);
  assert.match(deliverySource, /readOnly=\{row\.deliveryId != null\}/);
});
