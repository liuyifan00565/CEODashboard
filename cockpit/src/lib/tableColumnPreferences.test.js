import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  isColumnVisible,
  parseColumnPreferences,
  readColumnPreferences,
  toggleColumnPreference,
  visibleColumns,
  writeColumnPreferences,
} from './tableColumnPreferences.js';

const COLUMNS = [
  { key: 'owner', label: '负责人' },
  { key: 'balance', label: '算力余额' },
  { key: 'replyRate', label: '平均回复率', defaultVisible: false },
];

test('falls back to each column default when nothing is stored', () => {
  assert.deepEqual(visibleColumns(COLUMNS, {}).map((c) => c.key), ['owner', 'balance']);
});

test('an explicit stored choice overrides the default in both directions', () => {
  assert.equal(isColumnVisible(COLUMNS[2], { replyRate: true }), true);
  assert.equal(isColumnVisible(COLUMNS[0], { owner: false }), false);
});

// 这是这套存储格式存在的理由：以后加新列时，旧存档不应把它永久隐藏。
test('a column missing from an older stored record still uses its own default', () => {
  const stored = { owner: false };
  const columns = [...COLUMNS, { key: 'usage30Days', label: '近 30 日用量' }];
  assert.deepEqual(visibleColumns(columns, stored).map((c) => c.key), ['balance', 'usage30Days']);
});

test('toggling flips a column and preserves the rest', () => {
  const next = toggleColumnPreference(COLUMNS, { owner: true }, 'balance');
  assert.deepEqual(next, { owner: true, balance: false });
});

test('a locked column cannot be hidden, even by a stored false', () => {
  const columns = [{ key: 'owner', label: '负责人', locked: true }, ...COLUMNS.slice(1)];
  assert.equal(isColumnVisible(columns[0], { owner: false }), true);
  assert.deepEqual(toggleColumnPreference(columns, { owner: true }, 'owner'), { owner: true });
  assert.ok(visibleColumns(columns, { owner: false }).some((c) => c.key === 'owner'));
});

test('refuses to hide the last visible column', () => {
  const oneLeft = { owner: true, balance: false, replyRate: false };
  assert.deepEqual(toggleColumnPreference(COLUMNS, oneLeft, 'owner'), oneLeft);
});

test('ignores an unknown column key', () => {
  assert.deepEqual(toggleColumnPreference(COLUMNS, { owner: true }, 'nope'), { owner: true });
});

test('discards malformed or non-boolean stored values', () => {
  assert.deepEqual(parseColumnPreferences('not json'), {});
  assert.deepEqual(parseColumnPreferences('[1,2]'), {});
  assert.deepEqual(parseColumnPreferences('null'), {});
  assert.deepEqual(parseColumnPreferences('{"a":true,"b":"yes","c":1}'), { a: true });
});

test('round-trips through a storage implementation', () => {
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
  };
  assert.equal(writeColumnPreferences(storage, 'cols', { owner: false }), true);
  assert.deepEqual(readColumnPreferences(storage, 'cols'), { owner: false });
});

test('survives storage that throws, without losing the in-session choice', () => {
  const storage = {
    getItem: () => { throw new Error('denied'); },
    setItem: () => { throw new Error('quota'); },
  };
  assert.deepEqual(readColumnPreferences(storage, 'cols'), {});
  assert.equal(writeColumnPreferences(storage, 'cols', { owner: false }), false);
});
