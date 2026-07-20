// 更新时间: 2026-07-20 CST
// 更新内容: 锁定基于已校验备份的本月业务回退、强阻断与清空操作隔离。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const rollbackSource = readFileSync(new URL('./AdminDataRollbackSection.jsx', import.meta.url), 'utf8');
const adminDataSource = readFileSync(new URL('./AdminDataPage.jsx', import.meta.url), 'utf8');
const adminSystemCss = readFileSync(new URL('./AdminSystem.css', import.meta.url), 'utf8');

test('keeps backup rollback on dedicated status, preview and execute endpoints', () => {
  assert.match(rollbackSource, /authAwareFetch\('\/api\/admin\/data\/rollback\/status'\)/);
  assert.match(rollbackSource, /authAwareFetch\('\/api\/admin\/data\/rollback\/preview'/);
  assert.match(rollbackSource, /authAwareFetch\('\/api\/admin\/data\/rollback\/execute'/);
  assert.match(rollbackSource, /body: JSON\.stringify\(\{ previewId: preview\.previewId, password, confirmation: phrase \}\)/);
  assert.doesNotMatch(rollbackSource, /\/api\/admin\/data\/clear|current_month/);
});

test('blocks rollback until the server validates a recovery source and preview', () => {
  assert.match(rollbackSource, /sourceState === 'ready' \? \(/);
  assert.match(rollbackSource, /if \(sourceState !== 'ready' \|\| executionUnresolved \|\| previewState === 'loading'\) return;/);
  assert.match(rollbackSource, /if \(!body\?\.previewId \|\| !body\?\.confirmation\) throw new Error\('服务端未返回完整的回退预览，已阻止执行。'\);/);
  assert.match(rollbackSource, /Boolean\(preview\?\.previewId\)[\s\S]*?Boolean\(password\)[\s\S]*?phrase === confirmation/);
  assert.match(rollbackSource, /response\.status === 409[\s\S]*?setPreview\(null\)/);
});

test('shows the restore cutoff, three-way diff and explicit preserved data', () => {
  assert.match(rollbackSource, /回退本月业务改动/);
  assert.match(rollbackSource, /撤销本月新增、还原本月修改、补回本月删除；不是清空，也不是按日期删除/);
  assert.match(rollbackSource, /source\?\.cutoffLabel/);
  assert.match(rollbackSource, /撤销本月新增/);
  assert.match(rollbackSource, /还原本月修改/);
  assert.match(rollbackSource, /恢复本月删除/);
  assert.match(rollbackSource, /外部算力、账号、会话、基础资料、审计与迁移记录不参与回退/);
});

test('treats ambiguous execute responses as unresolved and blocks a repeat', () => {
  assert.match(rollbackSource, /\[408, 425, 429\]\.includes\(response\.status\) \|\| response\.status >= 500/);
  assert.match(rollbackSource, /body\?\.ok !== true \|\| body\?\.previewId !== preview\.previewId \|\| !body\?\.auditId/);
  assert.match(rollbackSource, /setExecutionUnresolved\(true\)/);
  assert.match(rollbackSource, /executionUnresolved \|\| executeState === 'submitting' \|\| executeState === 'unknown'/);
  assert.match(rollbackSource, /已暂停再次回退/);
});

test('renders preview and unresolved failures as alerts', () => {
  assert.match(rollbackSource, /executionUnresolved \|\| previewState === 'error' \|\| sourceState === 'error'/);
  assert.match(rollbackSource, /role=\{executionUnresolved \|\| previewState === 'error'/);
});

test('keeps permanent clear visibly separate and excludes compute and master data', () => {
  assert.match(adminDataSource, /<AdminDataRollbackSection onDataChanged=\{onDataChanged\} \/>/);
  assert.match(adminDataSource, /永久清空业务数据/);
  assert.match(adminDataSource, />清空全部业务数据<\/button>/);
  assert.match(adminDataSource, /外部算力数据、账号、会话、基础资料、迁移及审计记录保留/);
  assert.doesNotMatch(adminDataSource, /一键清空/);
});

test('uses the maintenance glass system for rollback surfaces', () => {
  assert.match(adminSystemCss, /\.adm-rollback-meta > div,[\s\S]*?background: var\(--glass-cell\);/);
  assert.match(adminSystemCss, /\.adm-table-shell--rollback[\s\S]*?border: 1px solid var\(--line\);/);
  assert.doesNotMatch(adminSystemCss.match(/\.adm-rollback-zone[\s\S]*?(?=\.adm-input,)/)?.[0] || '', /linear-gradient|radial-gradient/);
});
