import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('./MaintenancePage.jsx', import.meta.url), 'utf8');

test('org side nav counts staff across descendant departments, not direct members only', () => {
  // 线下销售部/根组织的人都挂在下级战区，直接成员计数会显示 0 人。
  const navItemsBlock = source.match(/const departmentNavItems = useMemo\(\(\) => departments\.map\(\(dept\) => \{[\s\S]*?\}\), \[departments, users\]\);/);
  assert.ok(navItemsBlock, 'departmentNavItems block should exist');
  assert.match(navItemsBlock[0], /getDescendantIds\(departments, dept\.id\)/);
  assert.match(navItemsBlock[0], /deptIds\.has\(user\.deptId\) && user\.enabled/);
});

test('org staff rows no longer show the sourceName label under each name', () => {
  assert.doesNotMatch(source, /<span>\{user\.sourceName\}<\/span>/);
});
