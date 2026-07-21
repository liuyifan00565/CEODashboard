import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('./MaintenancePage.jsx', import.meta.url), 'utf8');
const importConfigSource = readFileSync(new URL('../lib/maintenanceImportConfig.js', import.meta.url), 'utf8');

test('target maintenance is revenue-focused: actual is readonly text, only the target is an input', () => {
  // 实际回款为只读文本（权威业务事实汇总），不再渲染任何“完成/实际”输入框。
  assert.match(source, /mnt-target-actual-fact/);
  assert.match(source, /实际 <strong>\{formatWanCompact\(period\.actual\)\}<\/strong>/);
  assert.doesNotMatch(source, /label="完成"/);
  assert.doesNotMatch(source, /'actual', value/);
  // 只有目标是输入框。
  assert.match(source, /label="目标"[\s\S]*?onEdit\?\.\(row\.id, column\.key, 'target', value\)/);
});

test('target maintenance no longer renders opening or order rows', () => {
  // 开户数直接走算力接口、订单暂不使用：目标页不再渲染开户/订单的目标或实际。
  assert.doesNotMatch(source, /TargetCountPair/);
  assert.doesNotMatch(source, /'targetOpenings', value/);
  assert.doesNotMatch(source, /'actualOpenings', value/);
  assert.doesNotMatch(source, /'targetOrders', value/);
  assert.doesNotMatch(source, /'actualOrders', value/);
  assert.doesNotMatch(source, /开户预期/);
  assert.doesNotMatch(source, /订单预期/);
});

test('current month labels the readonly actual with the D-1 cutoff', () => {
  assert.match(source, /column\.targetCurrentMonth && <small className="mnt-target-asof-note">截至 D-1<\/small>/);
});

test('authoritative actual source note stays visible on the revenue-only layout', () => {
  assert.match(source, /实际回款来源：\$\{actualWritePolicy\.fields\.amount\.sourceLabel\}（只读）/);
  assert.match(source, /实际回款由业务事实自动汇总（只读）/);
  assert.match(source, /actualWritePolicy: d\.actualWritePolicy/);
});

test('the org-actual Excel override entry is removed from target maintenance', () => {
  // 目标页导入只保留“组织目标”计划模板；组织实际完成覆盖入口已删除。
  assert.match(source, /return \[getImportConfig\('target-maintenance'\)\]\.filter\(Boolean\);/);
  assert.doesNotMatch(source, /getImportConfig\('target-actual-import'\)/);
  assert.doesNotMatch(importConfigSource, /'target-actual-import': \{/);
  assert.doesNotMatch(importConfigSource, /label: '组织实际完成导入'/);
});

test('finance reconciliation compares finance totals with registered detail and stays read-only', () => {
  // 财务确认总额 − 已登记回款明细 = 待解释差额；财务总额只作对账基准，不提供任何覆盖入口。
  assert.match(source, /财务确认总额 − 已登记回款明细 = 待解释差额/);
  assert.match(source, /financeReconciliation: d\.financeReconciliation/);
  assert.match(source, /本年度尚未导入财务确认总额（公司月度业绩），暂无差额可对账。/);
  assert.match(source, /已对平/);
});

test('future target months are presented as expectations without editable actual facts', () => {
  assert.match(source, /未来目标不会由存量业务数据导入自动生成/);
  assert.match(source, /column\.targetPhase === 'future'/);
  assert.match(source, /未来预期/);
  assert.match(source, /futurePlanningWindow/);
  assert.match(source, /未来月份只维护目标预期；实际数据在业务发生后由事实数据形成/);
});
