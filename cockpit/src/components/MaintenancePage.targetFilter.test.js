import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const maintenancePageSource = readFileSync(new URL('./MaintenancePage.jsx', import.meta.url), 'utf8');

test('target maintenance organization tree filters the yearly target rows', () => {
  assert.match(maintenancePageSource, /function getNestedDescendantIds\(rootNode, selectedId\) \{/);
  assert.match(maintenancePageSource, /function targetRowBelongsToOrg\(row, selectedOrgIds\) \{/);
  assert.match(maintenancePageSource, /rowId\.startsWith\(summaryPrefix\) && selectedOrgIds\.has\(rowId\.slice\(summaryPrefix\.length\)\)/);
  assert.match(maintenancePageSource, /const visibleTargetRows = useMemo\(\(\) => \{/);
  assert.match(maintenancePageSource, /const deptRows = rowList\.filter\(\(row\) => row\.type === 'department' && row\.id !== 'summary-unassigned'\);/);
  assert.match(maintenancePageSource, /return deptRows\.filter\(\(row\) => targetRowBelongsToOrg\(row, selectedOrgIds\)\);/);
  assert.match(maintenancePageSource, /meta=\{`\$\{visibleDeptCount\} 个部门`\}/);
  assert.match(maintenancePageSource, /\{visibleTargetRows\.map\(\(row\) => \(/);
});
