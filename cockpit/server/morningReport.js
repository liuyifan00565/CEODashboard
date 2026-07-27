/*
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

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const RETRY_DELAY_MS = 30 * 60 * 1000;
const DAILY_HOUR = 8;
const DAILY_MINUTE = 30;
const CUSTOMER_PAGE_SIZE = 500;
const MAX_CUSTOMER_PAGES = 20;
const TOP_LOW_BALANCE = 3;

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
    anomalies.push(`本月回款完成率 ${formatNumber(completion)}%,落后时间进度 ${formatNumber(Math.abs(paceDelta))} 个百分点。`);
  }

  const roiWarns = (Array.isArray(snapshot?.channelRoi) ? snapshot.channelRoi : [])
    .filter((row) => row?.warn && row?.name);
  if (roiWarns.length) {
    anomalies.push(`渠道 ROI 低于 2:${roiWarns.map((row) => `${row.name} ${formatNumber(row.roi)}`).join('、')}。`);
  }

  const staleBoundary = beijingYmd(now, 2);
  if (!computeSnapshotDate) {
    anomalies.push('算力客户数据尚未同步落库,在险客户清单可能缺失。');
  } else if (computeSnapshotDate < staleBoundary) {
    anomalies.push(`算力客户数据未更新,快照仍停留在 ${computeSnapshotDate}。`);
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
    `低余额 ${lowBalance.length} 家、零用量 ${zeroUsage.length} 家、低用量 ${lowUsage.length} 家(共 ${judged.length} 家纳入判断)。`,
  ];

  const topLowBalance = [...lowBalance]
    .sort((a, b) => (Number(a.row.balance) || 0) - (Number(b.row.balance) || 0))
    .slice(0, TOP_LOW_BALANCE);
  topLowBalance.forEach((entry, index) => {
    const name = entry.row.owner || entry.row.phone || '未命名客户';
    const accountType = entry.row.accountType || '未标记版本';
    lines.push(`低余额第 ${index + 1}:${name}(${accountType})余额 ${formatWanPoints(entry.row.balance)},${entry.profile.action}。`);
  });

  return lines;
}

export function buildMorningReportMessage({ snapshot, customerRows = [], computeSnapshotDate = '', now = new Date() }) {
  const dateLabel = beijingDateLabel(now);
  const brief = buildBusinessBrief({
    meta: snapshot?.meta,
    kpi: snapshot?.kpi,
    derived: snapshot?.kpiDerived,
    channels: snapshot?.channels,
    versions: snapshot?.versions,
  });
  const briefLines = brief.facts.length ? brief.facts.map((fact) => fact.text) : [brief.text];
  const anomalies = buildAnomalyLines({ snapshot, computeSnapshotDate, now });
  const riskLines = buildRiskLines(customerRows);

  const paragraphs = [
    `### 经营早报 · ${dateLabel}`,
    `数据截止 ${snapshot?.meta?.businessAsOfDate || '未知'}(经营口径 D-1)`,
    '**一、经营简报**',
    ...briefLines.map((text) => `- ${text}`),
    '**二、异常项**',
    ...(anomalies.length ? anomalies : ['无。']).map((text) => `- ${text}`),
    '**三、在险客户**',
    ...riskLines.map((text) => `- ${text}`),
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

  const message = buildMorningReportMessage({ snapshot, customerRows, computeSnapshotDate, now });
  await sendDingTalkMarkdown({ webhookUrl, secret, ...message, fetchImpl, now });
  return { title: message.title, customers: customerRows.length, computeSnapshotDate };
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
