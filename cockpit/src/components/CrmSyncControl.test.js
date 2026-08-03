import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const controlUrl = new URL('./CrmSyncControl.jsx', import.meta.url);
const controlExists = existsSync(controlUrl);
const controlSource = controlExists ? readFileSync(controlUrl, 'utf8') : '';
const crmCss = readFileSync(new URL('./CrmSyncControl.css', import.meta.url), 'utf8');

test('renders the CRM sync control only for the exact super-admin role', () => {
  assert.equal(controlExists, true, 'CrmSyncControl.jsx must exist');
  assert.match(controlSource, /const isSuperAdmin = user\?\.role === 'super_admin';/);
  assert.match(controlSource, /useCrmSync\(\{[\s\S]*?enabled: isSuperAdmin,[\s\S]*?onComplete:/);
  assert.match(controlSource, /if \(!isSuperAdmin\) return null;/);
});

test('opens an accessible confirmation for the fixed server-side CRM scope', () => {
  assert.match(controlSource, /<button[\s\S]*?onClick=\{openConfirmation\}[\s\S]*?>[\s\S]*?从 CRM 同步/);
  assert.match(controlSource, /<AccessibleDialog[\s\S]*?open=\{confirmationOpen\}[\s\S]*?title="确认同步 CRM 经营数据"/);
  assert.match(controlSource, /将同步 23 类已授权对象，并刷新 2026 年 8 月起的经营回款与目标。/);
  assert.match(controlSource, /CRM 是 2026 年 8 月起的经营回款与目标权威来源/);
  assert.match(controlSource, /onClick=\{closeConfirmation\}[\s\S]*?>取消<\/button>/);
  assert.match(controlSource, /onClick=\{confirmStart\}[\s\S]*?>[\s\S]*?确认同步/);
  assert.doesNotMatch(controlSource, /startCrmSync|fetchCrmSyncStatus|credentials|object selection/);
});

test('locks only start acceptance and exposes running progress accessibly', () => {
  assert.match(controlSource, /lockClose=\{starting\}/);
  assert.match(controlSource, /disabled=\{starting \|\| running\}/);
  assert.match(controlSource, /aria-live="polite"/);
  assert.match(controlSource, /<progress[\s\S]*?value=\{completedObjectCount\}[\s\S]*?max=\{totalObjectCount\}/);
  assert.match(controlSource, /已完成 \{completedObjectCount\} \/ \{totalObjectCount\}/);
  assert.match(controlSource, /当前对象[\s\S]*?\{sync\?\.currentObject/);
  assert.match(controlSource, /记录[\s\S]*?\{recordCount\.toLocaleString\('zh-CN'\)\}/);
  assert.match(controlSource, /失败对象[\s\S]*?\{failedObjectCount\}/);
});

test('distinguishes all terminal outcomes and forwards only data-changing completions', () => {
  assert.match(controlSource, /status === 'success'/);
  assert.match(controlSource, /status === 'partial'/);
  assert.match(controlSource, /status === 'failed'/);
  assert.match(controlSource, /status === 'interrupted'/);
  assert.match(controlSource, /同步完成/);
  assert.match(controlSource, /部分同步完成/);
  assert.match(controlSource, /同步失败/);
  assert.match(controlSource, /同步已中断/);
  assert.match(controlSource, /sync\?\.errorMessage/);
  assert.match(
    controlSource,
    /completedSync\?\.status === 'success' \|\| completedSync\?\.status === 'partial'/,
  );
  assert.match(controlSource, /onCompleted\?\.\(completedSync\)/);
});

test('uses maintenance tokens, responsive wrapping, and reduced-motion handling', () => {
  assert.match(controlSource, /import '\.\/CrmSyncControl\.css';/);
  for (const token of [
    '--panel-2',
    '--line',
    '--txt',
    '--muted',
    '--good',
    '--semantic-warning',
    '--semantic-risk',
    '--focus-outline',
  ]) {
    assert.match(crmCss, new RegExp(`var\\(${token}\\)`));
  }
  assert.match(crmCss, /flex-wrap:\s*wrap/);
  assert.match(crmCss, /@media \(max-width:\s*720px\)/);
  assert.match(crmCss, /@media \(prefers-reduced-motion:\s*reduce\)/);
  const progressValueRule = crmCss.match(
    /\.mnt-crm-sync__progress::-webkit-progress-value\s*\{[\s\S]*?\}/,
  )?.[0] ?? '';
  const firefoxProgressValueRule = crmCss.match(
    /\.mnt-crm-sync__progress::-moz-progress-bar\s*\{[\s\S]*?\}/,
  )?.[0] ?? '';
  assert.match(progressValueRule, /background:\s*var\(--brand-purple\);/);
  assert.match(firefoxProgressValueRule, /background:\s*var\(--brand-purple\);/);
  assert.doesNotMatch(progressValueRule, /var\(--good\)/);
  assert.doesNotMatch(firefoxProgressValueRule, /var\(--good\)/);
  assert.match(crmCss, /\.mnt-crm-sync__outcome--success strong\s*\{[\s\S]*?color:\s*var\(--good\);/);
  assert.doesNotMatch(crmCss, /#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(crmCss, /gradient\(/i);
});
