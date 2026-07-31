/*
 * 更新时间: 2026-07-30 16:00:00 CST
 * 更新内容: 锁定弹窗叠放规则——后打开的在上，Esc/Tab 只由最上层响应。
 *          账户管理里「新增账户」和「可见页面」会同时打开，之前只能靠 DOM 顺序决定层级。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const dialogSource = readFileSync(new URL('./AccessibleDialog.jsx', import.meta.url), 'utf8');
const adminCss = readFileSync(new URL('./AdminSystem.css', import.meta.url), 'utf8');
const accountsSource = readFileSync(new URL('./AdminAccountsPage.jsx', import.meta.url), 'utf8');

test('open dialogs form a stack and the newest one renders on top', () => {
  assert.match(dialogSource, /const openDialogStack = \[\]/);
  assert.match(dialogSource, /openDialogStack\.push\(token\)/);
  assert.match(dialogSource, /setStackIndex\(openDialogStack\.length - 1\)/);
  // 层级取自栈深度，而不是写死的 100——否则后打开的弹窗会被先渲染的盖住。
  assert.match(dialogSource, /'--adm-dialog-z': 100 \+ stackIndex/);
  assert.match(adminCss, /\.adm-dialog \{[\s\S]*?z-index: var\(--adm-dialog-z, 100\);/);
  assert.doesNotMatch(adminCss, /\.adm-dialog \{[\s\S]*?\n  z-index: 100;/);
});

test('only the topmost dialog answers Escape and traps Tab', () => {
  assert.match(dialogSource, /function handleKeyDown\(event\) \{[\s\S]*?if \(openDialogStack\.at\(-1\) !== token\) return;/);
  // 守卫必须排在 Escape 分支之前，否则底下那个弹窗仍会跟着一起关。
  const guardAt = dialogSource.indexOf('openDialogStack.at(-1) !== token');
  const escapeAt = dialogSource.indexOf("event.key === 'Escape'");
  assert.ok(guardAt !== -1 && escapeAt !== -1 && guardAt < escapeAt);
});

test('closing a dialog pops exactly its own entry off the stack', () => {
  assert.match(dialogSource, /const at = openDialogStack\.indexOf\(token\);\s*if \(at !== -1\) openDialogStack\.splice\(at, 1\);/);
});

test('the account create flow can open the page picker on top of itself', () => {
  // 新增账户弹窗里有一个「可见页面」按钮，两个弹窗会同时开着。
  assert.match(accountsSource, /onClick=\{\(\) => setCreatePagesOpen\(true\)\}/);
  assert.match(accountsSource, /<PageAccessDialog\s+open=\{createPagesOpen\}/);
});
