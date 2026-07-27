/*
 更新时间: 2026-07-27 CST
 更新内容: 平台动态改为"每平台一个专属检索位"——淘宝/天猫、京东、拼多多、抖音各自
          独立检索并各出最重要 1 条,按固定顺序排列,保证核心平台每天有名额;
          旧闻过滤只看"来源日期",正文里的活动起止时间不再误杀进行中的活动;
          段名去掉"昨日"改为「平台动态与政策」。
 更新时间: 2026-07-27 CST
 更新内容: 行业动态拆为两路定向检索并行——平台动态(淘宝/京东/拼多多等,最多 3 条,排前)
          与行业政策(最多 2 条)各自独立检索、独立重试后合并,避免单路混合检索时
          平台活动被政策类新闻挤出搜索前排;段名改为「昨日平台动态与政策」。
 更新时间: 2026-07-27 CST
 更新内容: 在险客户口径调整——零用量按已流失剔除,点名清单改为「近期用量暴减」客户:
          以 5-10 天前同月快照为基线,近区间日均消耗跌破此前日均一半判暴减
          (此前日均 ≥ 5000 点/天才纳入);历史快照不足时提示待积累并保留总量统计。
 更新时间: 2026-07-27 CST
 更新内容: 新增「昨日政策与平台动态」段——通义 enable_search 联网搜索昨日电商政策与
          平台(淘宝/京东/拼多多等)活动,宁缺毋滥,无动态或搜索失败时整段省略,
          与 AI 点评并行请求互不阻塞。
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
import { buildCustomerRiskProfile, JUDGEMENT_EXCLUDED_ACCOUNT_TYPES } from '../src/lib/computeRisk.js';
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
const AI_COMMENTARY_TIMEOUT_MS = 45 * 1000;
const AI_MAX_LINES = 5;
const AI_SNAPSHOT_MAX_LENGTH = 12000;
const NEWS_TIMEOUT_MS = 60 * 1000;
// 用量暴减检测:客户快照的 deduct_points 是"本月累计"口径,暴减按日均速率比较——
// 基线取 5-10 天前同月最近快照(当月至少已过 7 天),近区间日均 ≤ 此前日均一半判暴减,
// 此前日均 ≥ 5000 点/天才纳入,过滤小账户噪音。阈值如需调整改这里即可。
const USAGE_CRASH_MIN_GAP_DAYS = 5;
const USAGE_CRASH_MAX_GAP_DAYS = 10;
const USAGE_CRASH_MIN_BASELINE_DAY = 7;
const USAGE_CRASH_MIN_PRIOR_DAILY = 5000;
const USAGE_CRASH_DROP_RATIO = 0.5;
const TOP_USAGE_CRASH = 3;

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

// 行业动态段:平台动态与行业政策拆成两路定向检索并行执行——单路混合检索时
// 政策类新闻常把平台活动挤出搜索前排,拆路后平台动态有专属检索配额。
// 提示词经过 A/B 验证:叠加过多"不得编造/格式管制"条款会把模型推向恒定输出「无」
// 的过度保守;数字纪律保留为一句软约束即可。
const NEWS_SHARED_RULES = [
  '只写有可靠公开来源的事;不确定真实性或时间的一律不写,宁缺毋滥;数字没把握就省略数字只说事件。',
  '每条格式:**平台或机构**·事件短句:一句对电商商家或客服场景的影响提示(来源:媒体或公告名,日期)。平台或机构名必须加粗,来源与日期必须标注。',
  '每行一条,不加编号;如果没有值得 CEO 知道的动态,只输出两个字:无。',
];
// 每个平台一个专属检索位,保证淘宝/京东/拼多多每天都有名额,不受搜索排名挤压。
const PLATFORM_NEWS_TARGETS = ['淘宝/天猫', '京东', '拼多多', '抖音电商'];
const NEWS_SCOPES = [
  ...PLATFORM_NEWS_TARGETS.map((platform) => ({
    key: `platform:${platform}`,
    maxLines: 1,
    maxAttempts: 2,
    // 平台路的旧闻过滤只针对"来源日期",放宽到 7 天;活动本身是持续窗口。
    staleDays: 7,
    systemPrompt: [
      '你是电商行业情报助手,为一家 AI 电商客服公司的 CEO 早报整理平台动态。',
      `只关注${platform}:正在进行或即将开始的大促活动(写明起止或截止时间)、平台补贴,以及最近一周内发布的商家规则/费率/客服考核变更;已结束的活动不要写。`,
      ...NEWS_SHARED_RULES,
      '只输出最重要的 1 条。',
    ].join('\n'),
    buildQuestion: (today) => `今天是 ${today}(北京时间)。${platform}现在正在进行或即将开始哪些大促活动?最近一周有什么商家规则、费率或平台补贴变更?请挑最重要的一条按要求输出。`,
  })),
  {
    key: 'policy',
    maxLines: 2,
    maxAttempts: 3,
    staleDays: 2,
    systemPrompt: [
      '你是电商行业情报助手,为一家 AI 电商客服公司的 CEO 早报整理行业政策动态。',
      '只收录国家或地方发布的与电商、直播带货、平台经济、消费促进相关的政策、监管文件或行政处罚。',
      '只写发生或发布于最近两天内的事。',
      ...NEWS_SHARED_RULES,
      '最多 2 条。',
    ].join('\n'),
    buildQuestion: (today) => `今天是 ${today}(北京时间)。最近一两天国家或地方有什么与电商、直播带货、平台经济、消费促进相关的新政策、监管文件或行政处罚?请按要求整理成早报动态。`,
  },
];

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

function daysBetweenYmd(fromYmd, toYmd) {
  return Math.round((Date.parse(`${toYmd}T00:00:00Z`) - Date.parse(`${fromYmd}T00:00:00Z`)) / (24 * 60 * 60 * 1000));
}

// 从历史快照日期里挑暴减基线:与最新快照同月、间隔 5-10 天、当月至少已过 7 天;取最近的一个。
export function pickCrashBaselineDate(snapshotDates, latestDate) {
  if (!latestDate) return '';
  const candidates = (snapshotDates || [])
    .filter((date) => date && date < latestDate && date.slice(0, 7) === latestDate.slice(0, 7))
    .filter((date) => Number(date.slice(8, 10)) >= USAGE_CRASH_MIN_BASELINE_DAY)
    .filter((date) => {
      const gap = daysBetweenYmd(date, latestDate);
      return gap >= USAGE_CRASH_MIN_GAP_DAYS && gap <= USAGE_CRASH_MAX_GAP_DAYS;
    })
    .sort();
  return candidates.at(-1) || '';
}

// 暴减判定:近区间日均消耗跌破此前日均的一半(deduct_points 为本月累计,需换算日均)。
export function detectUsageCrash({ customerRows = [], baselineUsageByPhone = {}, baselineDate, latestDate }) {
  if (!baselineDate || !latestDate) return null;
  const baselineDay = Number(baselineDate.slice(8, 10));
  const gapDays = daysBetweenYmd(baselineDate, latestDate);
  if (!baselineDay || gapDays <= 0) return null;

  const crashes = [];
  const seenPhones = new Set();
  for (const row of customerRows) {
    const phone = String(row.phone || '');
    if (!phone || seenPhones.has(phone)) continue;
    seenPhones.add(phone);
    if (JUDGEMENT_EXCLUDED_ACCOUNT_TYPES.some((type) => String(row.accountType || '').includes(type))) continue;

    const baselineUsage = Number(baselineUsageByPhone[phone]);
    if (!Number.isFinite(baselineUsage) || baselineUsage <= 0) continue;
    const priorDaily = baselineUsage / baselineDay;
    if (priorDaily < USAGE_CRASH_MIN_PRIOR_DAILY) continue;

    const intervalUsage = Math.max(0, (Number(row.usage) || 0) - baselineUsage);
    const recentDaily = intervalUsage / gapDays;
    if (recentDaily > priorDaily * USAGE_CRASH_DROP_RATIO) continue;

    crashes.push({
      phone,
      owner: row.owner || phone,
      accountType: row.accountType || '未标记版本',
      priorDaily: Math.round(priorDaily),
      recentDaily: Math.round(recentDaily),
      dropPercent: Math.round((1 - recentDaily / priorDaily) * 100),
    });
  }

  return crashes.sort((a, b) => b.dropPercent - a.dropPercent || b.priorDaily - a.priorDaily);
}

function buildRiskLines(customerRows, usageCrash) {
  if (!customerRows.length) {
    return ['算力客户数据缺失,今日无法给出在险客户清单。'];
  }

  const judged = customerRows
    .map((row) => ({ row, profile: buildCustomerRiskProfile(row) }))
    .filter((entry) => entry.profile.isJudgementAccount);
  const lowBalance = judged.filter((entry) => entry.profile.isLowBalance);
  // 零用量按已流失处理,不计入在险客户(本月累计口径下零用量=整月未使用)。
  const lowUsage = judged.filter((entry) => entry.profile.isLowUsage && !entry.profile.isZeroUsage);
  const activeJudged = judged.filter((entry) => !entry.profile.isZeroUsage);

  const crashCount = Array.isArray(usageCrash) ? `**${usageCrash.length}** 家` : '待数据积累';
  const lines = [
    `用量暴减 ${crashCount} · 低余额 **${lowBalance.length}** 家 · 低用量 **${lowUsage.length}** 家(共 ${activeJudged.length} 家纳入判断,零用量已按流失剔除)。`,
  ];

  if (Array.isArray(usageCrash)) {
    usageCrash.slice(0, TOP_USAGE_CRASH).forEach((entry) => {
      lines.push(`**${entry.owner}**(${entry.accountType})日均用量 ${formatWanPoints(entry.priorDaily)} → ${formatWanPoints(entry.recentDaily)},降 ${entry.dropPercent}% → 客成回访排查`);
    });
  } else {
    lines.push('暴减检测需同月 5 天以上的历史快照,当前数据不足,先看低余额与低用量总量。');
  }

  return lines;
}

// 匿名化 AI 输入:客户名单不出境到模型,只传计数与匿名化的暴减/风险统计。
function buildAiSnapshotForCommentary({ snapshot, customerRows, usageCrash }) {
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
      judged: judged.filter((entry) => !entry.profile.isZeroUsage).length,
      lowBalance: lowBalance.length,
      lowUsage: judged.filter((entry) => entry.profile.isLowUsage && !entry.profile.isZeroUsage).length,
      highRisk: judged.filter((entry) => entry.profile.isHighRisk && !entry.profile.isZeroUsage).length,
      // 零用量按已流失处理,不作为在险客户;仅告知模型剔除口径。
      zeroUsageChurnedExcluded: judged.filter((entry) => entry.profile.isZeroUsage).length,
      usageCrash: Array.isArray(usageCrash)
        ? usageCrash.slice(0, 5).map(({ accountType, priorDaily, recentDaily, dropPercent }) => ({
            accountType,
            priorDaily,
            recentDaily,
            dropPercent,
          }))
        : null,
    },
  };
}

export async function buildAiCommentary({ snapshot, customerRows = [], usageCrash = null, fetchImpl = fetch }) {
  const { apiKey, model, baseUrl } = getDashScopeConfig();
  if (!apiKey) {
    console.log('[morning-report] 未配置 DASHSCOPE_API_KEY,早报跳过 AI 点评段。');
    return null;
  }

  const snapshotText = JSON.stringify(buildAiSnapshotForCommentary({ snapshot, customerRows, usageCrash }))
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
        // 模型即使关闭思考开关也可能产生 reasoning tokens,预算需覆盖思考+正文。
        max_completion_tokens: 1600,
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`通义接口返回 HTTP ${response.status}`);
    }
    const payload = await response.json();
    const lines = parseAiLines(payload?.choices?.[0]?.message?.content, AI_MAX_LINES);
    return lines.length ? lines : null;
  } catch (err) {
    console.error(`[morning-report] AI 点评生成失败,早报降级为纯确定性版本:${err.message}`);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function parseAiLines(content, maxLines) {
  return String(content || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^(?:[-•*]\s+|\d+[.、)]\s*)/, '').trim())
    .filter(Boolean)
    .slice(0, maxLines);
}

// 平台名加粗由代码兜底,不依赖模型自觉。
function ensureBoldLead(line) {
  if (line.includes('**')) return line;
  const match = line.match(/^([^·:：]{2,24})([·:：])/);
  return match ? `**${match[1]}**${match[2]}${line.slice(match[0].length)}` : line;
}

// 只从"来源"标注里提取日期(2026-07-26 或 7月26日)用于旧闻过滤——
// 正文里的活动起止时间(如"7月15日开始")不参与过滤,避免误杀进行中的活动。
function newsLineDate(line, now) {
  const sourceIndex = line.indexOf('来源');
  if (sourceIndex < 0) return '';
  const segment = line.slice(sourceIndex);
  const iso = segment.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const cn = segment.match(/(\d{1,2})月(\d{1,2})日/);
  if (cn) {
    const year = new Date(now.getTime() + BEIJING_OFFSET_MS).getUTCFullYear();
    return `${year}-${cn[1].padStart(2, '0')}-${cn[2].padStart(2, '0')}`;
  }
  return '';
}

async function requestIndustryNews({ systemPrompt, question, maxLines, staleDays, fetchImpl, apiKey, model, baseUrl, now }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), NEWS_TIMEOUT_MS);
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
          { role: 'system', content: systemPrompt },
          { role: 'user', content: question },
        ],
        stream: false,
        enable_thinking: false,
        // DashScope 兼容模式原生联网搜索;forced_search 确保不凭记忆作答。
        enable_search: true,
        search_options: { forced_search: true },
        temperature: 0.2,
        // 搜索注入 + 默认思考会消耗大量 token,预算不足会把正文挤成「无」。
        max_completion_tokens: 2000,
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`通义接口返回 HTTP ${response.status}`);
    }
    const payload = await response.json();
    const parsed = parseAiLines(payload?.choices?.[0]?.message?.content, maxLines);
    if (!parsed.length || (parsed.length === 1 && /^无[。.]?$/.test(parsed[0].replace(/\*/g, '')))) {
      return null;
    }
    // 标注日期早于各路时限的旧闻直接丢弃(平台活动 7 天、政策 2 天)。
    const staleBoundary = beijingYmd(now, staleDays);
    const lines = parsed
      .map(ensureBoldLead)
      .filter((line) => {
        const lineDate = newsLineDate(line, now);
        if (lineDate && lineDate < staleBoundary) {
          console.log(`[morning-report] 丢弃过期动态(${lineDate}):${line.slice(0, 40)}…`);
          return false;
        }
        return true;
      });
    return lines.length ? lines : null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function buildIndustryNews({ now = new Date(), fetchImpl = fetch } = {}) {
  const { apiKey, model, baseUrl } = getDashScopeConfig();
  if (!apiKey) {
    console.log('[morning-report] 未配置 DASHSCOPE_API_KEY,早报跳过行业动态段。');
    return null;
  }

  // 检索词用自然问句:日期串开头的 query 会让联网搜索召回垃圾结果,模型只能回「无」。
  const today = beijingYmd(now, 0);

  // 两路定向检索并行;每路内部重试一次对冲搜索召回抖动。平台路排在前面。
  const scopeResults = await Promise.all(NEWS_SCOPES.map(async (scope) => {
    for (let attempt = 1; attempt <= scope.maxAttempts; attempt += 1) {
      try {
        const lines = await requestIndustryNews({
          systemPrompt: scope.systemPrompt,
          question: scope.buildQuestion(today),
          maxLines: scope.maxLines,
          staleDays: scope.staleDays,
          fetchImpl,
          apiKey,
          model,
          baseUrl,
          now,
        });
        if (lines) return lines;
        console.log(`[morning-report] 行业动态(${scope.key})第 ${attempt} 次搜索无结果${attempt < scope.maxAttempts ? ',重试' : ''}。`);
      } catch (err) {
        console.error(`[morning-report] 行业动态(${scope.key})第 ${attempt} 次请求失败:${err.message}`);
      }
    }
    return null;
  }));

  const merged = [...new Set(scopeResults.filter(Boolean).flat())];
  if (!merged.length) {
    console.log('[morning-report] 两路行业动态均无结果,早报省略该段。');
    return null;
  }
  return merged;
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

export function buildMorningReportMessage({ snapshot, customerRows = [], computeSnapshotDate = '', usageCrash = null, industryNews = null, aiCommentary = null, now = new Date() }) {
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
  const riskLines = buildRiskLines(customerRows, usageCrash);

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
    ...(Array.isArray(industryNews) && industryNews.length
      ? ['**📰 平台动态与政策**', ...industryNews.map((text) => `- ${text}`)]
      : []),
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
  let baselineDate = '';
  let baselineUsageByPhone = {};
  try {
    snapshot = await buildDashboardSnapshot(connection, { now: now.getTime() });
    try {
      const dateRows = await queryRows(connection, `
        SELECT DISTINCT DATE_FORMAT(snapshot_date, '%Y-%m-%d') AS snapshotDate
        FROM fact_compute_customer_snapshot
        ORDER BY snapshotDate
      `);
      const snapshotDates = dateRows.map((row) => row.snapshotDate);
      computeSnapshotDate = snapshotDates.at(-1) || '';
      baselineDate = pickCrashBaselineDate(snapshotDates, computeSnapshotDate);
      if (baselineDate) {
        const baselineRows = await queryRows(connection, `
          SELECT phone, SUM(deduct_points) AS baselineUsage
          FROM fact_compute_customer_snapshot
          WHERE snapshot_date = ?
          GROUP BY phone
        `, [baselineDate]);
        baselineUsageByPhone = Object.fromEntries(
          baselineRows.map((row) => [String(row.phone), Number(row.baselineUsage) || 0]),
        );
      } else {
        console.log('[morning-report] 无满足条件的同月历史快照(间隔 5-10 天),暴减检测跳过。');
      }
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

  const usageCrash = baselineDate
    ? detectUsageCrash({ customerRows, baselineUsageByPhone, baselineDate, latestDate: computeSnapshotDate })
    : null;

  const [industryNews, aiCommentary] = await Promise.all([
    buildIndustryNews({ now, fetchImpl }),
    buildAiCommentary({ snapshot, customerRows, usageCrash, fetchImpl }),
  ]);
  const message = buildMorningReportMessage({ snapshot, customerRows, computeSnapshotDate, usageCrash, industryNews, aiCommentary, now });
  await sendDingTalkMarkdown({ webhookUrl, secret, ...message, fetchImpl, now });
  return {
    title: message.title,
    customers: customerRows.length,
    computeSnapshotDate,
    crashBaselineDate: baselineDate || null,
    crashes: Array.isArray(usageCrash) ? usageCrash.length : null,
    news: Boolean(industryNews),
    ai: Boolean(aiCommentary),
    text: message.text,
  };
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
        const { text: _sentText, ...summary } = await runMorningReportPush();
        retried = false;
        console.log(`[morning-report] ${beijingNowString()} 早报推送完成:${JSON.stringify(summary)}`);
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
