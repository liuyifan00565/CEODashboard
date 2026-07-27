/*
 更新时间: 2026-07-27 CST
 更新内容: 早报改为爆款摘要体版式(emoji 分节、结论加粗),简报段补充目标缺口与
          回款环比(kpiDerived 既有口径),并新增「AI 点评」段——复用 dashscope
          通义链路做一次非流式调用,每条输出加粗结论+解读建议;AI 失败或未配
          DASHSCOPE_API_KEY 时该段自动省略,早报照发。客户名单不发送给模型,
          只传计数与匿名化低余额条目。
 更新时间: 2026-07-27 CST
 更新内容: 新增钉钉经营早报——每天北京时间 08:30 把经营简报、异常项与在险客户推送到
          钉钉群自定义机器人。数据全部读取本地 MySQL(经营快照 D-1 口径、算力客户
          最新落库快照),简报复用 lib/businessBrief、在险客户复用 lib/computeRisk,
          与驾驶舱页面同口径;异常项只复用既有规则(完成率落后时间进度、渠道 ROI<2、
          算力快照晚于 D-2),不新造阈值。未配置 DINGTALK_WEBHOOK_URL 时跳过;
          失败 30 分钟后重试一次,再失败等待次日。
*/
import crypto from 'node:crypto';

import { buildBusinessBrief } from '../src/lib/businessBrief.js';
import { buildCustomerRiskProfile } from '../src/lib/computeRisk.js';
import { createDbConnection, queryRows } from './db.js';
import { buildDashboardSnapshot } from './dashboardData.js';
import { loadComputeDbCustomerPage } from './computeDb.js';
import { msUntilNextBeijingTime } from './computeSyncScheduler.js';
import { getDashScopeConfig } from './dashscope.js';

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const RETRY_DELAY_MS = 30 * 60 * 1000;
const DAILY_HOUR = 8;
const DAILY_MINUTE = 30;
const CUSTOMER_PAGE_SIZE = 500;
const MAX_CUSTOMER_PAGES = 20;
const TOP_LOW_BALANCE = 3;
const AI_COMMENTARY_TIMEOUT_MS = 45 * 1000;
const AI_MAX_LINES = 5;
const AI_SNAPSHOT_MAX_LENGTH = 12000;

// AI 点评的风格与安全约束:爆款摘要体(结论加粗先行),数字只准来自快照。
const AI_COMMENTARY_PROMPT = [
  '你是成都福客人工智能 CEO 经营驾驶舱的经营分析助手,为 CEO 撰写钉钉早报的「AI 点评」段。',
  '风格参考流行的「本周 AI 大事」式要点摘要:每条先给一句有信息量的结论,再用一两句话解读可能原因或给出建议动作,语言干脆直接,不打官腔、不写客套话。',
  '快照中的数字和字段是唯一事实来源;不得编造、补填或使用快照外数字,必要计算必须能由快照字段直接复核。',
  '不得自行定义风险等级、红线或预警阈值;指标之间的相关性只能作为待验证假设,并说明建议核查的数据。',
  '数据不足以支撑的判断,直接写缺少什么数据,不得用常识补齐。',
  '输出 3 到 5 行,每行一条,格式:**结论短句**:解读与建议。除结论短句的粗体外不使用其他 Markdown 符号,不加编号,不加标题。',
  '输出中文。',
].join('\n');

export function morningReportConfigFromEnv() {
  return {
    webhookUrl: process.env.DINGTALK_WEBHOOK_URL || '',
    secret: process.env.DINGTALK_WEBHOOK_SECRET || '',
  };
}

export function hasMorningReportConfig() {
  return Boolean(morningReportConfigFromEnv().webhookUrl);
}

function beijingNowString(now = new Date()) {
  return new Date(now.getTime() + BEIJING_OFFSET_MS).toISOString().replace('T', ' ').slice(0, 19);
}

function beijingYmd(now, daysAgo = 0) {
  return new Date(now.getTime() + BEIJING_OFFSET_MS - daysAgo * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

function beijingDateLabel(now) {
  const shifted = new Date(now.getTime() + BEIJING_OFFSET_MS);
  return `${shifted.getUTCMonth() + 1}月${shifted.getUTCDate()}日`;
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function formatNumber(value) {
  return String(Math.round(Number(value) * 10) / 10);
}

function formatWanPoints(value) {
  return `${Math.round((Number(value) || 0) / 1000) / 10} 万点`;
}

// 异常项只复用驾驶舱既有口径:完成率落后时间进度(operatingOverviewMetrics.monthPaceDelta)、
// 渠道 ROI<2 告警(channelRoi.warn)、算力客户快照晚于北京时间 D-2(与 /api/compute-data 同底线)。
function buildAnomalyLines({ snapshot, computeSnapshotDate, now }) {
  const anomalies = [];
  const paceDelta = snapshot?.operatingOverviewMetrics?.monthPaceDelta;
  const completion = snapshot?.kpiDerived?.monthCompletion;
  if (isFiniteNumber(paceDelta) && paceDelta < 0 && isFiniteNumber(completion)) {
    anomalies.push(`**回款进度落后时间进度 ${formatNumber(Math.abs(paceDelta))} 个百分点**:本月完成率 ${formatNumber(completion)}%。`);
  }

  const roiWarns = (Array.isArray(snapshot?.channelRoi) ? snapshot.channelRoi : [])
    .filter((row) => row?.warn && row?.name);
  if (roiWarns.length) {
    anomalies.push(`**渠道 ROI 告警**:${roiWarns.map((row) => `${row.name} ${formatNumber(row.roi)}`).join('、')}(低于 2)。`);
  }

  const staleBoundary = beijingYmd(now, 2);
  if (!computeSnapshotDate) {
    anomalies.push('**算力数据未落库**:在险客户清单可能缺失。');
  } else if (computeSnapshotDate < staleBoundary) {
    anomalies.push(`**算力数据未更新**:客户快照停留在 ${computeSnapshotDate}。`);
  }

  return anomalies;
}

function buildRiskLines(customerRows) {
  if (!customerRows.length) {
    return ['算力客户数据缺失,今日无法给出在险客户清单。'];
  }

  const judged = customerRows
    .map((row) => ({ row, profile: buildCustomerRiskProfile(row) }))
    .filter((entry) => entry.profile.isJudgementAccount);
  const lowBalance = judged.filter((entry) => entry.profile.isLowBalance);
  const zeroUsage = judged.filter((entry) => entry.profile.isZeroUsage);
  const lowUsage = judged.filter((entry) => entry.profile.isLowUsage && !entry.profile.isZeroUsage);

  const lines = [
    `低余额 **${lowBalance.length}** 家 · 零用量 **${zeroUsage.length}** 家 · 低用量 **${lowUsage.length}** 家(共 ${judged.length} 家纳入判断)。`,
  ];

  const topLowBalance = [...lowBalance]
    .sort((a, b) => (Number(a.row.balance) || 0) - (Number(b.row.balance) || 0))
    .slice(0, TOP_LOW_BALANCE);
  topLowBalance.forEach((entry) => {
    const name = entry.row.owner || entry.row.phone || '未命名客户';
    const accountType = entry.row.accountType || '未标记版本';
    lines.push(`**${name}**(${accountType})余额仅 ${formatWanPoints(entry.row.balance)} → ${entry.profile.action}`);
  });

  return lines;
}

// 匿名化 AI 输入:客户名单不出境到模型,只传计数与低余额条目的版本/用量/余额。
function buildAiSnapshotForCommentary({ snapshot, customerRows }) {
  const judged = customerRows
    .map((row) => ({ row, profile: buildCustomerRiskProfile(row) }))
    .filter((entry) => entry.profile.isJudgementAccount);
  const lowBalance = judged.filter((entry) => entry.profile.isLowBalance);

  return {
    meta: snapshot?.meta,
    kpi: snapshot?.kpi,
    kpiDerived: snapshot?.kpiDerived,
    operating: snapshot?.operatingOverviewMetrics,
    channels: (Array.isArray(snapshot?.channels) ? snapshot.channels : [])
      .map(({ name, recovered, target, completion }) => ({ name, recovered, target, completion })),
    channelRoi: (Array.isArray(snapshot?.channelRoi) ? snapshot.channelRoi : [])
      .map(({ name, roi, warn }) => ({ name, roi, warn })),
    versions: (Array.isArray(snapshot?.versions) ? snapshot.versions : [])
      .map(({ key, name, units, recovered }) => ({ key, name, units, recovered })),
    openingAccountMetrics: snapshot?.openingAccountMetrics ?? [],
    computeRisk: {
      judged: judged.length,
      lowBalance: lowBalance.length,
      zeroUsage: judged.filter((entry) => entry.profile.isZeroUsage).length,
      lowUsage: judged.filter((entry) => entry.profile.isLowUsage && !entry.profile.isZeroUsage).length,
      highRisk: judged.filter((entry) => entry.profile.isHighRisk).length,
      topLowBalance: [...lowBalance]
        .sort((a, b) => (Number(a.row.balance) || 0) - (Number(b.row.balance) || 0))
        .slice(0, 5)
        .map((entry) => ({
          accountType: entry.row.accountType,
          usage: entry.row.usage,
          balance: entry.row.balance,
        })),
    },
  };
}

export async function buildAiCommentary({ snapshot, customerRows = [], fetchImpl = fetch }) {
  const { apiKey, model, baseUrl } = getDashScopeConfig();
  if (!apiKey) {
    console.log('[morning-report] 未配置 DASHSCOPE_API_KEY,早报跳过 AI 点评段。');
    return null;
  }

  const snapshotText = JSON.stringify(buildAiSnapshotForCommentary({ snapshot, customerRows }))
    .slice(0, AI_SNAPSHOT_MAX_LENGTH);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), AI_COMMENTARY_TIMEOUT_MS);
  try {
    const response = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: AI_COMMENTARY_PROMPT },
          { role: 'user', content: `请基于以下经营快照撰写今日早报点评。\n\n快照 JSON:\n${snapshotText}` },
        ],
        stream: false,
        // 思考模式要求流式返回,早报是一次性非流式调用,固定关闭。
        enable_thinking: false,
        temperature: 0.25,
        max_completion_tokens: 700,
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`通义接口返回 HTTP ${response.status}`);
    }
    const payload = await response.json();
    const content = payload?.choices?.[0]?.message?.content || '';
    const lines = content
      .split(/\r?\n/)
      .map((line) => line.replace(/^(?:[-•*]\s+|\d+[.、)]\s*)/, '').trim())
      .filter(Boolean)
      .slice(0, AI_MAX_LINES);
    return lines.length ? lines : null;
  } catch (err) {
    console.error(`[morning-report] AI 点评生成失败,早报降级为纯确定性版本:${err.message}`);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// 目标缺口与回款环比来自 kpiDerived 既有口径,不新造指标。
function buildGapLine(snapshot) {
  const gap = snapshot?.kpiDerived?.monthGap;
  const mom = snapshot?.kpiDerived?.monthMoM;
  const target = snapshot?.kpi?.monthTarget;
  if (!isFiniteNumber(gap) || !isFiniteNumber(target) || target <= 0) return '';

  const momText = isFiniteNumber(mom) && mom !== 0
    ? `,回款环比上月 ${mom > 0 ? '+' : ''}${formatNumber(mom)}%`
    : '';
  return gap > 0
    ? `**距月度目标还差 ${formatNumber(gap)} 万**${momText}。`
    : `**本月目标已达成**${momText}。`;
}

export function buildMorningReportMessage({ snapshot, customerRows = [], computeSnapshotDate = '', aiCommentary = null, now = new Date() }) {
  const dateLabel = beijingDateLabel(now);
  const brief = buildBusinessBrief({
    meta: snapshot?.meta,
    kpi: snapshot?.kpi,
    derived: snapshot?.kpiDerived,
    channels: snapshot?.channels,
    versions: snapshot?.versions,
  });
  const briefLines = brief.facts.length ? brief.facts.map((fact) => fact.text) : [brief.text];
  const gapLine = buildGapLine(snapshot);
  const anomalies = buildAnomalyLines({ snapshot, computeSnapshotDate, now });
  const riskLines = buildRiskLines(customerRows);

  const paragraphs = [
    `### ☀️ 经营早报 · ${dateLabel}`,
    `数据截止 ${snapshot?.meta?.businessAsOfDate || '未知'}(经营口径 D-1)`,
    '**📊 经营大盘**',
    ...briefLines.map((text) => `- ${text}`),
    ...(gapLine ? [`- ${gapLine}`] : []),
    '**⚠️ 异常雷达**',
    ...(anomalies.length ? anomalies : ['✅ 今日无异常。']).map((text) => `- ${text}`),
    '**🚨 在险客户**',
    ...riskLines.map((text) => `- ${text}`),
    ...(Array.isArray(aiCommentary) && aiCommentary.length
      ? ['**🧠 AI 点评**', ...aiCommentary.map((text) => `- ${text}`)]
      : []),
  ];

  return {
    title: `经营早报 ${dateLabel}`,
    text: paragraphs.join('\n\n'),
  };
}

export function signDingTalkWebhookUrl(webhookUrl, secret, timestamp) {
  if (!secret) return webhookUrl;
  const sign = crypto.createHmac('sha256', secret).update(`${timestamp}\n${secret}`).digest('base64');
  const joiner = webhookUrl.includes('?') ? '&' : '?';
  return `${webhookUrl}${joiner}timestamp=${timestamp}&sign=${encodeURIComponent(sign)}`;
}

export async function sendDingTalkMarkdown({ webhookUrl, secret = '', title, text, fetchImpl = fetch, now = new Date() }) {
  const url = signDingTalkWebhookUrl(webhookUrl, secret, now.getTime());
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ msgtype: 'markdown', markdown: { title, text } }),
  });
  if (!response.ok) {
    throw new Error(`钉钉接口返回 HTTP ${response.status}`);
  }
  const payload = await response.json().catch(() => ({}));
  if (payload.errcode !== 0) {
    throw new Error(`钉钉返回错误:${payload.errcode ?? '未知'} ${payload.errmsg || ''}`.trim());
  }
  return payload;
}

async function loadAllComputeCustomerRows() {
  const rows = [];
  let total = Infinity;
  for (let page = 1; rows.length < total && page <= MAX_CUSTOMER_PAGES; page += 1) {
    const result = await loadComputeDbCustomerPage({ page, pageSize: CUSTOMER_PAGE_SIZE });
    total = Number(result.total) || 0;
    if (!result.rows.length) break;
    rows.push(...result.rows);
  }
  return rows;
}

export async function runMorningReportPush({ now = new Date(), fetchImpl = fetch } = {}) {
  const { webhookUrl, secret } = morningReportConfigFromEnv();
  if (!webhookUrl) {
    throw new Error('未配置 DINGTALK_WEBHOOK_URL,无法推送钉钉早报。');
  }

  const connection = await createDbConnection();
  let snapshot;
  let computeSnapshotDate = '';
  try {
    snapshot = await buildDashboardSnapshot(connection, { now: now.getTime() });
    try {
      const dateRows = await queryRows(connection, `
        SELECT DATE_FORMAT(MAX(snapshot_date), '%Y-%m-%d') AS snapshotDate
        FROM fact_compute_customer_snapshot
      `);
      computeSnapshotDate = dateRows[0]?.snapshotDate || '';
    } catch (err) {
      console.error(`[morning-report] 算力快照日期读取失败:${err.message}`);
    }
  } finally {
    await connection.end();
  }

  let customerRows = [];
  try {
    customerRows = await loadAllComputeCustomerRows();
  } catch (err) {
    console.error(`[morning-report] 算力客户读取失败,早报降级为无在险客户清单:${err.message}`);
  }

  const aiCommentary = await buildAiCommentary({ snapshot, customerRows, fetchImpl });
  const message = buildMorningReportMessage({ snapshot, customerRows, computeSnapshotDate, aiCommentary, now });
  await sendDingTalkMarkdown({ webhookUrl, secret, ...message, fetchImpl, now });
  return { title: message.title, customers: customerRows.length, computeSnapshotDate, ai: Boolean(aiCommentary) };
}

export function startMorningReportScheduler({ hour = DAILY_HOUR, minute = DAILY_MINUTE } = {}) {
  if (!hasMorningReportConfig()) {
    console.log('[morning-report] 未配置 DINGTALK_WEBHOOK_URL,跳过钉钉早报定时推送。');
    return null;
  }

  let retried = false;

  function schedule(delayMs) {
    const timer = setTimeout(async () => {
      try {
        const result = await runMorningReportPush();
        retried = false;
        console.log(`[morning-report] ${beijingNowString()} 早报推送完成:${JSON.stringify(result)}`);
        schedule(msUntilNextBeijingTime(hour, minute));
      } catch (err) {
        console.error(`[morning-report] ${beijingNowString()} 早报推送失败:${err.message}`);
        if (!retried) {
          retried = true;
          console.log('[morning-report] 30 分钟后重试一次。');
          schedule(RETRY_DELAY_MS);
        } else {
          retried = false;
          schedule(msUntilNextBeijingTime(hour, minute));
        }
      }
    }, delayMs);
    timer.unref?.();
    return timer;
  }

  const firstDelay = msUntilNextBeijingTime(hour, minute);
  console.log(`[morning-report] 钉钉早报定时器已启动,下次运行:北京时间每天 ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}(${Math.round(firstDelay / 60000)} 分钟后)。`);
  return schedule(firstDelay);
}
