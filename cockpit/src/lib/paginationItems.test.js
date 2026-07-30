import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// paginationItems 定义在页面组件里（组件是 JSX，测试进程无法直接 import），
// 这里取出函数体在隔离作用域里求值，保证被测的就是页面真正用的那份实现。
// 先把行尾归一成 LF：Windows 检出（core.autocrlf）拿到的是 CRLF，
// 下面找的 '\n}\n' 在 CRLF 文件里实际是 '\r\n}\r\n'，永远匹配不到 →
// indexOf 返回 -1 → 切出空串 → new Function 抛 ReferenceError。
// 这个测试因此在 Windows 上必挂、在 CI 上必过，症状与被测逻辑毫无关系。
const source = readFileSync(new URL('../components/CurrentCustomersPage.jsx', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n');
const start = source.indexOf('export function paginationItems');
const end = source.indexOf('\n}\n', start) + 3;
const paginationItems = new Function(`${source.slice(start, end).replace('export function', 'function')}; return paginationItems;`)();

test('页数不多时全部铺开，不出现省略号', () => {
  assert.deepEqual(paginationItems(1, 1), [1]);
  assert.deepEqual(paginationItems(3, 7), [1, 2, 3, 4, 5, 6, 7]);
});

test('首末页始终可点，当前页两侧各留一页', () => {
  // 5745 条 / 每页 50 = 115 页：这正是要解决的「点 250 次下一页」场景。
  assert.deepEqual(paginationItems(57, 115), [1, 'gap-left', 56, 57, 58, 'gap-right', 115]);
});

test('贴近两端时滑窗顶到边，仍然保持 7 个位置', () => {
  assert.deepEqual(paginationItems(1, 115), [1, 2, 3, 4, 5, 'gap-right', 115]);
  assert.deepEqual(paginationItems(115, 115), [1, 'gap-left', 111, 112, 113, 114, 115]);
});

// 这是按钮不跳动的根因：条目数一旦随页码变化，整行宽度就会变。
test('条目数在任何页码下恒为 7', () => {
  for (let page = 1; page <= 115; page += 1) {
    assert.equal(paginationItems(page, 115).length, 7, `第 ${page} 页槽位数应为 7`);
  }
  for (const count of [8, 9, 20, 999]) {
    for (const page of [1, 2, Math.ceil(count / 2), count - 1, count]) {
      assert.equal(paginationItems(page, count).length, 7, `${page}/${count} 槽位数应为 7`);
    }
  }
});

test('页码不重复、单调递增，且不会越界', () => {
  for (const [page, count] of [[1, 115], [2, 115], [57, 115], [114, 115], [115, 115], [4, 9], [1, 8], [8, 8]]) {
    const numbers = paginationItems(page, count).filter((item) => typeof item === 'number');
    assert.deepEqual(numbers, [...new Set(numbers)], `${page}/${count} 不应有重复页码`);
    assert.deepEqual(numbers, [...numbers].sort((a, b) => a - b), `${page}/${count} 应递增`);
    assert.ok(numbers.every((n) => n >= 1 && n <= count), `${page}/${count} 不应越界`);
    assert.ok(numbers.includes(page), `${page}/${count} 必须包含当前页`);
  }
});
