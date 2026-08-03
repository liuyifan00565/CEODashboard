// 更新时间: 2026-07-21 CST
// 更新内容: 锁定完整工作簿逐项覆盖确认、人员与产品版本停用影响及受保护引用边界。
// 更新时间: 2026-07-20 CST
// 更新内容: 锁定日级修正记录覆盖确认与上月月末灾备恢复的入口、文案和风险隔离。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  EMPTY_FULL_IMPORT_WORKBOOK_CODE,
  EMPTY_FULL_IMPORT_WORKBOOK_MESSAGE,
  countAdminDataWritableRows,
} from '../lib/adminDataWorkbookSchema.js';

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
  assert.match(rollbackSource, /灾难恢复：恢复到上月月末/);
  assert.match(rollbackSource, /仅用于整批经营数据严重损坏；执行后，上月月末之后的全部业务变更都会丢失，包括正确录入的数据/);
  assert.match(rollbackSource, /source\?\.cutoffLabel/);
  assert.match(rollbackSource, /撤销本月新增/);
  assert.match(rollbackSource, /还原本月修改/);
  assert.match(rollbackSource, /恢复本月删除/);
  assert.match(rollbackSource, /不属于日数据的 30 天撤销；外部积分、账号、会话、基础资料、审计与迁移记录不参与恢复/);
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

test('keeps scoped clear visible while disaster recovery and permanent clear stay collapsed and separate', () => {
  assert.match(adminDataSource, /<AdminDataClearPanel onDataChanged=\{onDataChanged\} \/>[\s\S]*?<details className="adm-danger-operations">/);
  assert.match(adminDataSource, /<details className="adm-danger-operations">/);
  assert.match(adminDataSource, /高级危险操作/);
  assert.match(adminDataSource, /<AdminDataRollbackSection onDataChanged=\{onDataChanged\} \/>[\s\S]*?id="admin-clear-all-title"/);
  assert.match(adminDataSource, /永久清空经营事实、业务目标与成本/);
  assert.match(adminDataSource, />预览影响并永久清空<\/button>/);
  assert.match(adminDataSource, /外部同步积分事实、账号、基础资料和审计记录保留/);
  assert.doesNotMatch(adminDataSource, />清空全部业务数据<\/button>/);
  assert.doesNotMatch(adminDataSource, /一键清空/);
});

test('requires a second confirmation before Excel can overwrite pending daily corrections', () => {
  assert.match(adminDataSource, /DAILY_CORRECTIONS_OVERWRITE_CONFIRMATION_REQUIRED/);
  assert.match(adminDataSource, /X-Confirm-Daily-Correction-Overwrite/);
  assert.match(adminDataSource, /确认覆盖尚未同步的日级修正记录/);
  assert.match(adminDataSource, /overwriteImpact\?\.dates/);
  assert.match(adminDataSource, /overwriteImpact\?\.datasets/);
  assert.match(adminDataSource, /30 天撤销立即失效/);
});

test('requires an independent state-bound confirmation for every replaced Excel dataset', () => {
  assert.match(adminDataSource, /IMPORT_REPLACE_CONFIRMATION_REQUIRED/);
  assert.match(adminDataSource, /X-Confirm-Replace-Data/);
  assert.match(adminDataSource, /X-Replace-Data-Token/);
  assert.match(adminDataSource, /完整快照覆盖确认/);
  assert.match(adminDataSource, /15 类业务数据的覆盖快照/);
  assert.match(adminDataSource, /组织、渠道和渠道来源 Sheet 仅校验已有编码/);
  assert.match(adminDataSource, /数据库现有业务行/);
  assert.match(adminDataSource, /工作簿业务数据行/);
  assert.match(adminDataSource, /现有未来目标与成本/);
  assert.match(adminDataSource, /工作簿未来目标与成本/);
  assert.match(adminDataSource, /逐项展示数据库现有 → 工作簿传入及将停用行数/);
  assert.match(adminDataSource, /现有人员\/产品版本/);
  assert.match(adminDataSource, /将停用人员\/产品版本/);
  assert.match(adminDataSource, /人员或产品版本未出现在工作簿中时会被停用/);
  assert.match(adminDataSource, /managedItems/);
  assert.match(adminDataSource, /依次完成两次确认/);
  assert.match(adminDataSource, /confirmReplaceData: true/);
  assert.match(adminDataSource, /replaceDataImpact\?\.confirmed === true/);
  assert.match(adminDataSource, /overwriteImpact\?\.confirmed === true/);
});

test('explains how full import, permanent clear, daily correction and future targets relate', () => {
  assert.match(adminDataSource, /完整工作簿会覆盖模板承载的数据/);
  assert.match(adminDataSource, /“10_组织目标”中 2026 年 8 月前的历史目标/);
  assert.match(adminDataSource, /不会从回款、客户或订单事实推导目标/);
  assert.match(adminDataSource, /组织、渠道和渠道来源 Sheet 仅校验已有编码/);
  assert.match(adminDataSource, /日常原始事实错误请重新导入对应工作簿/);
  assert.match(adminDataSource, /2026 年 8 月起的经营回款与目标请在 CRM 维护后重新同步/);
  assert.match(adminDataSource, /永久清空都可能造成大范围数据丢失/);
  assert.match(adminDataSource, /外部同步积分事实/);
});

test('blocks an empty full-import workbook and directs deletion to the scoped clear panel', () => {
  assert.equal(EMPTY_FULL_IMPORT_WORKBOOK_CODE, 'EMPTY_FULL_IMPORT_WORKBOOK');
  assert.match(EMPTY_FULL_IMPORT_WORKBOOK_MESSAGE, /空模板等价为清空/);
  assert.match(EMPTY_FULL_IMPORT_WORKBOOK_MESSAGE, /独立清除入口/);
  assert.equal(countAdminDataWritableRows({ '00_说明': 3 }), 0);
  assert.equal(countAdminDataWritableRows({ '00_说明': 3, '01_组织': 1 }), 0);
  assert.equal(countAdminDataWritableRows({ '01_组织': 1, '02_人员': 1 }), 1);
  assert.equal(countAdminDataWritableRows({ '03_渠道': 1, '05_产品版本': 1 }), 1);
  assert.equal(countAdminDataWritableRows({ '01_组织': 1, '22_回款日报': 1 }), 1);
  assert.match(adminDataSource, /emptyFullImport = result\.valid && countAdminDataWritableRows\(result\.rowCounts\) === 0/);
  assert.match(adminDataSource, /setMessage\(checkedResult\.valid[\s\S]*?emptyFullImport[\s\S]*?EMPTY_FULL_IMPORT_WORKBOOK_MESSAGE/);
  assert.match(adminDataSource, /body\?\.code === EMPTY_FULL_IMPORT_WORKBOOK_CODE/);
});

test('uses the maintenance glass system for rollback surfaces', () => {
  assert.match(adminSystemCss, /\.adm-danger-operations \{[\s\S]*?background: var\(--glass\);/);
  assert.match(adminSystemCss, /\.adm-rollback-meta > div,[\s\S]*?background: var\(--glass-cell\);/);
  assert.match(adminSystemCss, /\.adm-table-shell--rollback[\s\S]*?border: 1px solid var\(--line\);/);
  assert.doesNotMatch(adminSystemCss.match(/\.adm-rollback-zone[\s\S]*?(?=\.adm-input,)/)?.[0] || '', /linear-gradient|radial-gradient/);
});
