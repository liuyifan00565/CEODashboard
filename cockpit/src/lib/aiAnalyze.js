/*
 * AI 经营分析共享逻辑：小人助手浮窗与看板二级弹窗的 AI 面板共用同一套
 * DashScope（通义 Qwen3.7 Max）流式读取与错误解析，避免两处重复实现。
 */

export const AI_KEY_MISSING_MESSAGE =
  'AI 深度分析未启用，请在服务端配置 DASHSCOPE_API_KEY。基础经营简报可先使用当前页面数据生成。';

export function readAiErrorMessage(text, status) {
  let detail = text;

  try {
    const payload = JSON.parse(text);
    detail = payload?.error || payload?.message || text;
  } catch {
    detail = text;
  }

  if (/DASHSCOPE_API_KEY|ALIBABA_API_KEY/.test(detail)) {
    return AI_KEY_MISSING_MESSAGE;
  }

  return detail || `AI 分析接口返回 ${status}`;
}

export async function readAiAnalysisStream(response, onChunk, signal) {
  let output = '';
  const emit = (chunk) => {
    if (!chunk) return;
    output += chunk;
    onChunk(chunk);
  };
  const throwIfAborted = () => {
    if (!signal?.aborted) return;
    if (typeof signal.throwIfAborted === 'function') signal.throwIfAborted();
    const error = new Error('AI 分析已停止');
    error.name = 'AbortError';
    throw error;
  };

  throwIfAborted();
  if (!response.body) {
    const text = await response.text();
    throwIfAborted();
    emit(text);
    if (!output.trim()) throw new Error('AI 分析未返回正文，请重试。');
    return output;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();

  while (true) {
    throwIfAborted();
    const { value, done } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    emit(chunk);
  }

  const tail = decoder.decode();
  emit(tail);
  throwIfAborted();
  if (!output.trim()) throw new Error('AI 分析未返回正文，请重试。');
  return output;
}
