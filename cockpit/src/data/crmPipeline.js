// 更新时间: 2026-08-03 CST
// 更新内容: 新增 CRM 线索与商机驾驶舱数据加载器。
export async function loadCrmPipeline({ signal, fetchImpl = fetch } = {}) {
  const response = await fetchImpl('/api/crm-pipeline', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `CRM 销售管道加载失败（HTTP ${response.status}）`);
  }
  return payload;
}
