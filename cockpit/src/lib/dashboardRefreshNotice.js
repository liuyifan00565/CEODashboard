const STALE_DATA_MESSAGE = '数据刷新失败，当前仍显示上次成功数据';

export function getDashboardRefreshNotice(state = {}) {
  if (state.status !== 'ready' || !state.error) return null;
  return { message: STALE_DATA_MESSAGE, retryLabel: '重新尝试' };
}
