/*
 * 结构化分析上下文端点：把直读库产出的事实以 JSON 返回，供前端「秒出关键事实」渲染，
 * 不必等待大模型生成。大模型只负责判断（结论/原因/动作），事实由前端结构化呈现。
 */
import {
  buildRevenueAnalysisContext,
  buildRenewalDbContext,
  buildComputeDbContext,
  buildCrossModuleDbContext,
  buildOverallAnalysisContext,
} from './aiAnalysisContext.js';

const BUILDERS = {
  revenue: (month) => buildRevenueAnalysisContext({ month }),
  renewal: (month) => buildRenewalDbContext({ month }),
  compute: () => buildComputeDbContext(),
  crossmodule: () => buildCrossModuleDbContext(),
  overall: () => buildOverallAnalysisContext(),
};

export async function handleAnalysisContextRequest(req, res) {
  if (req.method !== 'GET') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: '只支持 GET 请求' }));
    return;
  }

  const url = new URL(req.url, 'http://localhost');
  const kind = String(url.searchParams.get('kind') || '').trim();
  const rawMonth = String(url.searchParams.get('month') || '').trim();
  const month = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : undefined;

  const builder = BUILDERS[kind];
  if (!builder) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: `不支持的分析口径：${kind || '(空)'}` }));
    return;
  }

  const data = await builder(month);
  res.writeHead(data ? 200 : 503, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data ? { kind, data } : { error: '分析上下文暂不可用' }));
}
