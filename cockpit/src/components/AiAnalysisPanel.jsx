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
import ShinyText from './ShinyText/ShinyText';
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
          const cls = `aip-ul${block.conclusion ? ' aip-ul--conclusion' : ''}${block.muted ? ' aip-ul--muted' : ''}`;
          return (
            <ul className={cls} key={index}>
              {block.items.map((item, j) => <li key={j}>{item}</li>)}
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
  const listRef = useRef(null);
  const abortRef = useRef(null);
  const lastAutoRunKeyRef = useRef(null);

  useEffect(() => {
    if (!listRef.current) return;
    const list = listRef.current;
    const last = list.lastElementChild;
    // 助手回答钉「顶端」而不是底部：流式追加会不断变长，钉底会把开头的
    // 经营结论一路推出视口，用户只看得到回答的尾巴。
    if (last && String(last.className).includes('--assistant')) {
      list.scrollTop = Math.max(0, last.offsetTop - list.offsetTop - 8);
    } else {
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
  // 正文还停留在初始月份。提示数组每次渲染都会重建，因此只用 kind+month 作为重跑键。
  useEffect(() => {
    if (!autoRunFirst || quickPrompts.length === 0) return;
    const autoRunKey = `${analysisTarget?.kind || 'snapshot'}:${analysisTarget?.month || ''}`;
    if (lastAutoRunKeyRef.current === autoRunKey) return;
    lastAutoRunKeyRef.current = autoRunKey;
    runPrompt(quickPrompts[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRunFirst, analysisTarget?.kind, analysisTarget?.month]);

  async function submit(rawPrompt, { promptId = null, hideQuestion = false, target } = {}) {
    const question = String(rawPrompt ?? '').trim();
    if (!question) return;

    // 切换分析：中断上一条、清空当前结果，只保留本次。
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const assistantId = makeId('assistant');
    const next = [];
    if (!hideQuestion) next.push({ id: makeId('user'), role: 'user', content: question });
    next.push({ id: assistantId, role: 'assistant', content: '' });

    setActiveId(promptId);
    setError('');
    setLoading(true);
    setMessages(next);

    try {
      const response = await authAwareFetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, snapshot, analysisTarget: target || analysisTarget }),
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
      if (err.name !== 'AbortError') {
        const message = err.message || 'AI 分析失败，请稍后重试。';
        setError(message);
        setMessages((current) => current.filter((item) => !(item.id === assistantId && !item.content)));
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
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
  }

  return (
    <section className="aip" aria-label="AI 分析对话框">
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
              onClick={() => runPrompt(item)}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {facts && <AnalysisFacts kind={facts.kind} data={facts.data} />}

      <div className="aip-message-list" ref={listRef}>
        {messages.map((message) => (
          <div className={`aip-message aip-message--${message.role}`} key={message.id}>
            <span className="aip-message-role">{message.role === 'user' ? '你' : 'AI'}</span>
            <div className="aip-message-body">
              {message.content ? (
                message.role === 'assistant'
                  ? <AnalysisBody content={message.content} />
                  : message.content
              ) : (loading ? (
                <ShinyText
                  text="正在分析经营数据..."
                  speed={2}
                  delay={0}
                  color="#B9C2D4"
                  shineColor="#ffffff"
                  spread={120}
                  direction="left"
                  yoyo={false}
                  pauseOnHover={false}
                  disabled={false}
                />
              ) : null)}
            </div>
          </div>
        ))}
      </div>

      {error && <div className="aip-error">{error}</div>}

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
