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
  /const OrgMaintenancePage[\s\S]*?(?=const ChannelMaintenancePage)/,
)?.[0] ?? '';
const deliverySource = maintenanceSource.match(
  /const DeliveryMaintenancePage[\s\S]*?(?=function MaintenanceSideNav)/,
)?.[0] ?? '';

test('maintenance navigation exposes each data responsibility in the intended group', () => {
  assert.deepEqual([...new Set(MAINTENANCE_MENU.map((item) => item.section))], [
    '数据状态',
    '主数据',
    '计划/成本',
    '业务事实',
  ]);
  assert.ok(MAINTENANCE_MENU.some((item) => item.key === 'org-maintenance'));
  assert.ok(MAINTENANCE_MENU.some((item) => item.key === 'customer-management'));
  assert.ok(MAINTENANCE_MENU.some((item) => item.key === 'delivery-maintenance'));
  assert.match(appSource, /activeMaintenanceMenu === 'customer-management'[\s\S]*?<CustomerManagementPage \/>/);
  assert.match(sidebarCss, /data-transition-key="maintenance"[\s\S]*?-webkit-line-clamp: 3/);
});

test('cost maintenance owns cost facts but delegates channel master data', () => {
  assert.doesNotMatch(costSource, /addCostChannel|新增渠道|deleteCostChannel/);
  assert.match(costSource, /新增、改名或停用渠道请到“渠道维护”/);
  // "收入调整"已更名"退款冲减"并转为只读事实（统一退款统计），成本页不再提供编辑。
  assert.doesNotMatch(costSource, /收入调整/);
  assert.match(costSource, /退款冲减 \{formatWanOrDash\(period\.refund\)\}/);
  assert.doesNotMatch(costSource, /'refund', e\.target\.value/);
  assert.match(maintenanceSource, /costType: 'delivery'/);
  assert.match(costSource, /channelRows\.every\(\(costRow\) => costRow\.periods\?\.\[monthKey\]\?\.laborConfigured\)/);
});

test('organization maintenance edits master data and renders fact performance readonly', () => {
  assert.match(orgSource, /staffCode/);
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
