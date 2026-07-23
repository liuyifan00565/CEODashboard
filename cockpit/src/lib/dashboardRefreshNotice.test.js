import test from 'node:test';
import assert from 'node:assert/strict';
import { getDashboardRefreshNotice } from './dashboardRefreshNotice.js';

test('only exposes a stale-data notice when a ready snapshot refresh fails', () => {
  assert.equal(getDashboardRefreshNotice({ status: 'loading', error: '' }), null);
  assert.equal(getDashboardRefreshNotice({ status: 'error', error: 'table secret' }), null);
  assert.deepEqual(getDashboardRefreshNotice({ status: 'ready', error: 'table secret' }), {
    message: '数据刷新失败，当前仍显示上次成功数据',
    retryLabel: '重新尝试',
  });
});
