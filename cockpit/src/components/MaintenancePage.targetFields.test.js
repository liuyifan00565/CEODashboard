import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('./MaintenancePage.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('./MaintenancePage.css', import.meta.url), 'utf8');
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
  // 开户数直接走积分接口、订单暂不使用：目标页不再渲染开户/订单的目标或实际。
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

test('target maintenance removes reconciliation and pending-attribution sections', () => {
  assert.doesNotMatch(source, /mnt-finance-reconcile/);
  assert.doesNotMatch(source, /financeReconciliation/);
  assert.doesNotMatch(source, /PendingRevenueDialog/);
  assert.doesNotMatch(source, /处理待归属/);
  assert.match(source, /row\.type === 'department' && row\.id !== 'summary-unassigned'/);
});

test('every pre-cutover department month has a target input and the pill is centered close to the actual row', () => {
  assert.match(source, /const editable = row\.type === 'department' && \(column\.month \|\| annual\)\s*&& !column\.targetCrmOwned\s*&& row\.id !== 'summary-all' && row\.id !== 'summary-company-public';/);
  assert.doesNotMatch(source, /deptIdsWithChildren/);
  assert.match(source, /value=\{displayValue\}/);
  assert.match(source, /placeholder="填写"/);
  assert.match(css, /\.mnt-target-edit-row\s*\{[\s\S]*?grid-template-columns: 28px 118px;[\s\S]*?justify-content: center;[\s\S]*?width: 100%;/);
  assert.match(css, /\.mnt-target-edit-row \.mnt-target-input-wrap\s*\{[\s\S]*?align-self: center;[\s\S]*?height: 26px;[\s\S]*?box-sizing: border-box;/);
  assert.match(css, /\.mnt-target-edit-row \.mnt-target-input\s*\{[\s\S]*?align-self: stretch;[\s\S]*?line-height: 1;/);
  assert.match(css, /\.mnt-target-edit-stack\s*\{[\s\S]*?gap: 5px;/);
  assert.match(css, /\.mnt-target-edit-stack \.mnt-target-actual-fact\s*\{[\s\S]*?min-height: 18px;/);
});

test('annual target input preserves filled months and allocates only the blank months', () => {
  assert.match(source, /const annual = column\.key === 'year';/);
  assert.match(source, /onAnnualEdit\?\.\(row, value\)/);
  assert.match(source, /distributeAnnualTargetAcrossBlankMonths\(preservedMonthlyTargets, value\)/);
  assert.match(source, /previouslyGenerated\.has\(draftKey\) \? 0 : currentValue/);
  assert.match(source, /保留已填写月份，并把剩余全年目标平均分配到空白月份/);
});

test('CRM-owned target months are readonly and identify CRM as the source', () => {
  assert.match(source, /2026 年 8 月起目标由纷享销客 CRM 维护/);
  assert.match(source, /!column\.targetCrmOwned/);
  assert.match(source, /column\.targetPhase === 'future'/);
  assert.match(source, /CRM 目标/);
  assert.match(source, /futurePlanningWindow/);
  assert.match(source, /请在 CRM 修改后重新同步/);
});
