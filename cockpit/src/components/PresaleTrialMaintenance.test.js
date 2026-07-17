import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const pageSource = readFileSync(new URL('./MaintenancePage.jsx', import.meta.url), 'utf8');
const dialogSource = readFileSync(new URL('./MaintenanceImportDialog.jsx', import.meta.url), 'utf8');

test('presale maintenance page exposes main, behavior and assignment templates', () => {
  assert.match(pageSource, /const PresaleTrialMaintenancePage = forwardRef/);
  assert.match(pageSource, /getImportConfig\('presale-trial-maintenance'\)/);
  assert.match(pageSource, /getImportConfig\('presale-trial-behavior-import'\)/);
  assert.match(pageSource, /getImportConfig\('presale-trial-assignment-import'\)/);
  assert.match(pageSource, /\['target-maintenance', 'presale-trial-maintenance'\]\.includes\(activePage\)/);
});

test('multi-sheet import error names the configured supported sheets', () => {
  assert.match(dialogSource, /支持：\$\{importConfigs\.map\(\(item\) => item\.sheetName \|\| item\.label\)\.join\('、'\)\}/);
  assert.doesNotMatch(dialogSource, /未在 Excel 中识别到“组织目标”或“组织实际完成”/);
});
