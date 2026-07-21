import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('./CustomerWorkbookImportSection.jsx', import.meta.url), 'utf8');

test('customer workbook import performs a server impact preview before enabling confirmation', () => {
  assert.match(source, /customer-workbook\/import\?preview=1/);
  assert.match(source, /!preview\?\.impact/);
  assert.match(source, /数据库影响/);
  assert.match(source, /人员主数据变更/);
  assert.match(source, /新增客户主档/);
  assert.match(source, /待人工确认的同名客户/);
  assert.match(source, /impact\?\.canImport === false/);
  assert.match(source, /替换客户工作簿试用快照/);
});

test('customer workbook write explicitly confirms the reviewed data impact', () => {
  assert.match(source, /'X-Confirm-Data-Impact': 'true'/);
  assert.match(source, /'X-Customer-Import-Preview-Token': preview\.previewToken/);
  assert.match(source, /previewToken: body\?\.previewToken/);
  assert.match(source, /CUSTOMER_IMPORT_PREVIEW_STALE/);
  assert.match(source, /确认数据库影响并导入/);
});
