/*
 * 可复用的 AI 经营分析面板。
 * 交互模型：单结果视图（非聊天累加）。
 *  - autoRunFirst=true 时，打开即自动生成「默认分析」（第一个快捷选项）。
 *  - 点击任一选项：清空当前分析，切换生成该选项的分析（替换，不累加）。
 *  - 自由提问：作为一次新的单结果分析（显示问题 + 回答）。
 * 数据快照与提问透传到 /api/ai/analyze，由通义 Qwen3.7 Max 流式生成。
 */
import { useEffect, useRef, useState } from 'react';

import AppIcon from './AppIcon';
import AnalysisFacts from './AnalysisFacts';
import { authAwareFetch } from '../lib/auth';
import { readAiAnalysisStream, readAiErrorMessage } from '../lib/aiAnalyze';
import './AiAnalysisPanel.css';

function makeId(prefix) {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

const DEFAULT_INTRO = {
  id: 'intro',
  role: 'assistant',
  content: '我会基于当前面板的经营数据做分析。点上方选项切换分析，或直接提问。',
};

function parseEvidenceItem(value) {
  const match = String(value || '').match(
    /(发布日期|官网路径日期)\s*[：:]\s*(20\d{2}-\d{2}-\d{2})\s*[｜|]\s*发布机构\s*[：:]\s*([^｜|]+)\s*[｜|]\s*(?:文件或事件|文件|标题)\s*[：:]\s*([^｜|]+)\s*[｜|]\s*(?:判断|摘要)\s*[：:]\s*(.+)$/,
  );
  if (!match) return null;
  return {
    dateLabel: match[1].trim(),
    date: match[2].trim(),
    issuer: match[3].trim(),
    title: match[4].trim(),
    judgment: match[5].trim(),
  };
}

function sourceLabel(value, index) {
  try {
    return `官网来源 ${index + 1} · ${new URL(value).hostname}`;
  } catch {
    return `官网来源 ${index + 1}`;
  }
}

// 把「【类别】+ · 小点」的分析文本解析成有层次的标题 / 项目符号块，提升可读性。
function AnalysisBody({ content }) {
  const blocks = [];
  let list = null;
  const closeList = () => {
    if (list && list.length) {
      const prev = blocks[blocks.length - 1];
      blocks.push({
        type: 'ul',
        items: list,
        conclusion: Boolean(prev && prev.type === 'h' && prev.conclusion),
        muted: Boolean(prev && prev.type === 'h' && prev.muted),
        sources: Boolean(prev && prev.type === 'h' && /(?:联网|官方)来源/.test(prev.text)),
      });
    }
    list = null;
  };
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { closeList(); continue; }
    const head = line.match(/^【\s*(.+?)\s*】\s*(.*)$/);
    if (head) {
      closeList();
      const isConclusion = /经营结论|结论/.test(head[1]);
      const isGap = /数据缺口|缺口/.test(head[1]);
      blocks.push({ type: 'h', text: head[1], conclusion: isConclusion, muted: isGap });
      if (head[2]) list = [head[2]];
      continue;
    }
    const bullet = line.match(/^[·•\-*]\s*(.+)$/) || line.match(/^\d+[.)、]\s*(.+)$/);
    if (bullet) {
      if (!list) list = [];
      list.push(bullet[1]);
      continue;
    }
    closeList();
    blocks.push({ type: 'p', text: line });
  }
  closeList();

  return (
    <div className="aip-analysis">
      {blocks.map((block, index) => {
        if (block.type === 'h') {
          const cls = `aip-h${block.conclusion ? ' aip-h--conclusion' : ''}${block.muted ? ' aip-h--muted' : ''}`;
          return <div className={cls} key={index}>{block.text}</div>;
        }
        if (block.type === 'ul') {
          const cls = `aip-ul${block.conclusion ? ' aip-ul--conclusion' : ''}${block.muted ? ' aip-ul--muted' : ''}${block.sources ? ' aip-ul--sources' : ''}`;
          return (
            <ul className={cls} key={index}>
              {block.items.map((item, j) => {
                const evidence = parseEvidenceItem(item);
                if (evidence) {
                  return (
                    <li className="aip-evidence" key={j}>
                      <div className="aip-evidence-judgment">{evidence.judgment}</div>
                      <div className="aip-evidence-meta">
                        <time dateTime={evidence.date}>{evidence.dateLabel} {evidence.date}</time>
                        <span>{evidence.issuer}</span>
                      </div>
                      <div className="aip-evidence-title">{evidence.title}</div>
                    </li>
                  );
                }
                if (block.sources && /^https?:\/\//i.test(item)) {
                  return (
                    <li key={j}>
                      <a href={item} target="_blank" rel="noreferrer">{sourceLabel(item, j)}</a>
                    </li>
                  );
                }
                return <li key={j}>{item}</li>;
              })}
            </ul>
          );
        }
        return <p className="aip-p" key={index}>{block.text}</p>;
      })}
    </div>
  );
}

export default function AiAnalysisPanel({
  title = 'AI 经营分析',
  subtitle = '通义 Qwen3.7 Max · 当前页面数据',
  snapshot,
  analysisTarget,
  quickPrompts = [],
  intro,
  onClose,
  autoRunFirst = false,
}) {
  const [messages, setMessages] = useState(() => [intro ?? DEFAULT_INTRO]);
  const [activeId, setActiveId] = useState(null);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [facts, setFacts] = useState(null);
  const [activeAnalysisTarget, setActiveAnalysisTarget] = useState(analysisTarget);
  const listRef = useRef(null);
  const abortRef = useRef(null);
  const anchoredAssistantRef = useRef(null);

  useEffect(() => {
    if (!listRef.current) return;
    const list = listRef.current;
    const last = list.lastElementChild;
    // 助手回答钉「顶端」而不是底部：流式追加会不断变长，钉底会把开头的
    // 经营结论一路推出视口，用户只看得到回答的尾巴。
    if (last && String(last.className).includes('--assistant')) {
      const lastMessage = messages.at(-1);
      if (lastMessage?.id !== anchoredAssistantRef.current) {
        anchoredAssistantRef.current = lastMessage?.id || null;
        list.scrollTop = Math.max(0, last.offsetTop - list.offsetTop - 8);
      }
    } else {
      anchoredAssistantRef.current = null;
      list.scrollTop = list.scrollHeight;
    }
  }, [messages, loading]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // 关键事实走结构化接口，秒出；不依赖大模型流式生成。
  useEffect(() => {
    if (!analysisTarget?.kind) return undefined;
    setFacts(null);
    let alive = true;
    const controller = new AbortController();
    const params = new URLSearchParams({ kind: analysisTarget.kind });
    if (analysisTarget.month) params.set('month', analysisTarget.month);
    (async () => {
      try {
        const res = await authAwareFetch(`/api/analysis/context?${params.toString()}`, { signal: controller.signal });
        if (!res.ok) return;
        const json = await res.json();
        if (alive && json?.data) setFacts({ kind: json.kind, data: json.data });
      } catch {
        // 事实条取不到不影响 AI 分析主流程。
      }
    })();
    return () => { alive = false; controller.abort(); };
  }, [analysisTarget?.kind, analysisTarget?.month]);

  // 打开即自动生成默认分析；同一弹窗内切换报告月时也自动重跑，避免事实条已换月、
  // 正文还停留在初始月份。不要在这里手工记“已经运行”：开发模式 StrictMode 会
  // 模拟一次 setup → cleanup → setup，第二次 setup 必须重启第一次被 cleanup 中止的请求。
  useEffect(() => {
    if (!autoRunFirst || quickPrompts.length === 0) return;
    runPrompt(quickPrompts[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRunFirst, analysisTarget?.kind, analysisTarget?.month]);

  async function submit(rawPrompt, { promptId = null, hideQuestion = false, target } = {}) {
    const question = String(rawPrompt ?? '').trim();
    if (!question) return;
    const requestTarget = target || analysisTarget;

    // 切换分析：中断上一条、清空当前结果，只保留本次。
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const assistantId = makeId('assistant');
    const next = [];
    if (!hideQuestion) next.push({ id: makeId('user'), role: 'user', content: question });
    next.push({ id: assistantId, role: 'assistant', content: '' });

    setActiveId(promptId);
    setActiveAnalysisTarget(requestTarget);
    setError('');
    setLoading(true);
    setMessages(next);

    try {
      const response = await authAwareFetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, snapshot, analysisTarget: requestTarget }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text();
        throw new Error(readAiErrorMessage(text, response.status));
      }

      await readAiAnalysisStream(
        response,
        (chunk) => {
          setMessages((current) => current.map((item) => (
            item.id === assistantId ? { ...item, content: `${item.content}${chunk}` } : item
          )));
        },
        controller.signal,
      );
    } catch (err) {
      // 中止、空流和接口错误都不能在面板里遗留一个没有正文的 AI 气泡。
      // 已经收到部分正文时则保留，方便用户看到中止前的有效内容。
      setMessages((current) => current.filter((item) => !(item.id === assistantId && !item.content)));
      if (err.name !== 'AbortError') {
        const message = err.message || 'AI 分析失败，请稍后重试。';
        setError(message);
      }
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
        abortRef.current = null;
      }
    }
  }

  function runPrompt(item) {
    submit(item.prompt, { promptId: item.id, hideQuestion: true, target: item.analysisTarget });
  }

  function submitDraft() {
    if (!draft.trim()) return;
    submit(draft, { promptId: null, hideQuestion: false });
    setDraft('');
  }

  function stopStreaming() {
    setMessages((current) => current.map((item) => (
      item.role === 'assistant' && !item.content
        ? { ...item, content: '分析已停止。可重新选择分析项，或在下方继续提问。' }
        : item
    )));
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
  }

  return (
    <section className="aip" aria-label="AI 分析对话框" aria-busy={loading}>
      <header className="aip-head">
        <div className="aip-head-copy">
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        {onClose && (
          <button className="aip-close" type="button" aria-label="关闭 AI 分析" onClick={onClose}>
            <AppIcon name="close" size={17} />
          </button>
        )}
      </header>

      {quickPrompts.length > 0 && (
        <div className="aip-quick-list" aria-label="分析选项">
          {quickPrompts.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`aip-quick${item.id === activeId ? ' aip-quick--active' : ''}`}
              aria-pressed={item.id === activeId}
              onClick={() => runPrompt(item)}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {facts && <AnalysisFacts kind={facts.kind} data={facts.data} />}

      <div className="aip-message-list" ref={listRef} aria-live="polite">
        {messages.map((message) => (
          <div className={`aip-message aip-message--${message.role}`} key={message.id}>
            <span className="aip-message-role">{message.role === 'user' ? '你' : 'AI'}</span>
            <div className="aip-message-body">
              {message.content ? (
                message.role === 'assistant'
                  ? <AnalysisBody content={message.content} />
                  : message.content
              ) : (loading ? (
                <div className="aip-loading" role="status">
                  <span className="aip-loading-spinner" aria-hidden="true" />
                  <span>
                    {facts
                      ? activeAnalysisTarget?.webSearch
                        ? '关键事实已就绪，正在联网核验并生成分析…'
                        : '关键事实已就绪，正在生成分析…'
                      : activeAnalysisTarget?.webSearch
                        ? '正在读取关键事实并联网核验…'
                        : '正在读取关键事实并生成分析…'}
                  </span>
                </div>
              ) : null)}
            </div>
          </div>
        ))}
      </div>

      {error && <div className="aip-error" role="alert">{error}</div>}

      <form
        className="aip-compose"
        onSubmit={(event) => {
          event.preventDefault();
          submitDraft();
        }}
      >
        <textarea
          value={draft}
          rows={2}
          placeholder="也可以直接问这张卡的经营数据..."
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              submitDraft();
            }
          }}
        />
        {loading ? (
          <button className="aip-send" type="button" onClick={stopStreaming}>
            停止
          </button>
        ) : (
          <button className="aip-send" type="submit" disabled={!draft.trim()}>
            发送
          </button>
        )}
      </form>
    </section>
  );
}
