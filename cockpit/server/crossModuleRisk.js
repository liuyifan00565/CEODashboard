/*
 * 跨模块经营风险数据端点：返回结构化 JSON（不经过大模型），供前端渲染
 * 「客户流失预警」面板（回款敞口 + 高风险客户名单）。数据由 buildCrossModuleDbContext 直读库产出。
 */
import { buildCrossModuleDbContext } from './aiAnalysisContext.js';

export async function handleCrossModuleRiskRequest(req, res) {
  if (req.method !== 'GET') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: '只支持 GET 请求' }));
    return;
  }

  const data = await buildCrossModuleDbContext();
  res.writeHead(data ? 200 : 503, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data || { error: '跨模块经营风险数据暂不可用' }));
}
