// 更新时间: 2026-07-27 CST
// 更新内容: 版式改爆款摘要体后同步断言;新增缺口/环比行与 AI 点评段(生成、降级、渲染)测试。
// 更新时间: 2026-07-27 CST
// 更新内容: 新增钉钉经营早报单元测试——消息拼装口径、异常项规则、加签 URL、
//          发送错误处理与未配置时定时器跳过。
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import {
  buildAiCommentary,
  buildIndustryNews,
  buildMorningReportMessage,
  detectUsageCrash,
  hasMorningReportConfig,
  pickCrashBaselineDate,
  sendDingTalkMarkdown,
  signDingTalkWebhookUrl,
  startMorningReportScheduler,
} from './morningReport.js';

// 2026-07-27 08:30 北京时间。
const NOW = new Date('2026-07-27T00:30:00Z');

const SNAPSHOT = {
  meta: { monthLabel: '7月', businessAsOfDate: '2026-07-26' },
  kpi: { monthRecovered: 812.5, monthTarget: 1000 },
  kpiDerived: { monthCompletion: 81.3, monthGap: 187.5, monthMoM: 12.3 },
  operatingOverviewMetrics: { monthPaceDelta: -5.4 },
  channelRoi: [
    { name: '代理', roi: 1.6, warn: true },
    { name: '线上', roi: 3.2, warn: false },
  ],
  channels: [
    { name: '线上', recovered: 400, target: 420, completion: 95.2 },
    { name: '华东线下', recovered: 100, target: 200, completion: 50 },
  ],
  versions: [
    { key: 'zhuoyue', name: '卓越版', units: 30 },
    { key: 'qihang', name: '启航版', units: 10 },
  ],
};

const CUSTOMERS = [
  { owner: '客户甲', accountType: '卓越版', phone: '13800000001', usage: 500000, balance: 900000, averageReplyRate: 80 },
  { owner: '客户乙', accountType: '启航版', phone: '13800000002', usage: 120000, balance: 320000, averageReplyRate: 75 },
  { owner: '客户丙', accountType: '定制版', phone: '13800000003', usage: 0, balance: 5000000, averageReplyRate: 0 },
  { owner: '客户丁', accountType: '启航版', phone: '13800000004', usage: 8000, balance: 4000000, averageReplyRate: 70 },
  { owner: '试用客户', accountType: '试用版', phone: '13800000005', usage: 0, balance: 0, averageReplyRate: 0 },
];

const USAGE_CRASH = [
  { phone: '13800000001', owner: '客户甲', accountType: '卓越版', priorDaily: 21429, recentDaily: 10000, dropPercent: 53 },
];

test('早报消息包含简报、异常项与在险客户三段,并与页面口径一致', () => {
  const message = buildMorningReportMessage({
    snapshot: SNAPSHOT,
    customerRows: CUSTOMERS,
    computeSnapshotDate: '2026-07-26',
    usageCrash: USAGE_CRASH,
    now: NOW,
  });

  assert.equal(message.title, '经营早报 7月27日');
  assert.match(message.text, /### ☀️ 经营早报 · 7月27日/);
  assert.match(message.text, /数据截止 2026-07-26/);
  assert.match(message.text, /\*\*📊 经营大盘\*\*/);
  assert.match(message.text, /7月回款 812\.5 万，目标 1000 万，完成率 81\.3%/);
  assert.match(message.text, /\*\*距月度目标还差 187\.5 万\*\*,回款环比上月 \+12\.3%/);
  assert.match(message.text, /\*\*回款进度落后时间进度 5\.4 个百分点\*\*:本月完成率 81\.3%/);
  assert.match(message.text, /\*\*渠道 ROI 告警\*\*:代理 1\.6\(低于 2\)/);
  assert.doesNotMatch(message.text, /线上 3\.2/);
  // 试用版不纳入判断,零用量(丙)按流失剔除:3 家入判,低余额 2(甲/乙)、低用量 1(丁)。
  assert.match(message.text, /用量暴减 \*\*1\*\* 家 · 低余额 \*\*2\*\* 家 · 低用量 \*\*1\*\* 家\(共 3 家纳入判断,零用量已按流失剔除\)/);
  // 点名清单为暴减客户,带日均前后对比与降幅。
  assert.match(message.text, /\*\*客户甲\*\*\(卓越版\)日均用量 2\.1 万点 → 1 万点,降 53% → 客成回访排查/);
  assert.doesNotMatch(message.text, /余额仅/);
  // 未提供 AI 点评时不渲染该段。
  assert.doesNotMatch(message.text, /AI 点评/);
});

test('暴减基线挑选:同月、间隔 5-10 天、当月至少已过 7 天', () => {
  assert.equal(pickCrashBaselineDate(['2026-07-19', '2026-07-21', '2026-07-26'], '2026-07-26'), '2026-07-21');
  // 间隔不足 5 天:无基线。
  assert.equal(pickCrashBaselineDate(['2026-07-24', '2026-07-26'], '2026-07-26'), '');
  // 跨月不比较(累计口径月初清零)。
  assert.equal(pickCrashBaselineDate(['2026-06-27', '2026-07-03'], '2026-07-03'), '');
  // 基线日过早(当月未满 7 天)不作基线。
  assert.equal(pickCrashBaselineDate(['2026-07-05', '2026-07-11'], '2026-07-11'), '');
});

test('暴减判定:日均腰斩才命中,小账户与排除版本不误报', () => {
  const crashes = detectUsageCrash({
    latestDate: '2026-07-26',
    baselineDate: '2026-07-21',
    baselineUsageByPhone: {
      13800000001: 450000, // 甲:此前日均 21429,近 5 天日均 10000 → 暴减 53%
      13800000002: 100000, // 乙:此前日均 4762,低于 5000 门槛 → 不纳入
      13800000005: 300000, // 试用客户:排除版本 → 不纳入
    },
    customerRows: [
      { phone: '13800000001', owner: '客户甲', accountType: '卓越版', usage: 500000 },
      { phone: '13800000002', owner: '客户乙', accountType: '启航版', usage: 120000 },
      { phone: '13800000005', owner: '试用客户', accountType: '试用版', usage: 300000 },
      { phone: '13800000006', owner: '新客户', accountType: '卓越版', usage: 800000 }, // 无基线 → 跳过
    ],
  });
  assert.equal(crashes.length, 1);
  assert.equal(crashes[0].owner, '客户甲');
  assert.equal(crashes[0].priorDaily, 21429);
  assert.equal(crashes[0].recentDaily, 10000);
  assert.equal(crashes[0].dropPercent, 53);

  // 无基线日期时返回 null(检测不可用,而非 0 家)。
  assert.equal(detectUsageCrash({ customerRows: [], baselineUsageByPhone: {}, baselineDate: '', latestDate: '2026-07-26' }), null);
});

test('历史快照不足时在险客户段提示待积累', () => {
  const message = buildMorningReportMessage({
    snapshot: SNAPSHOT,
    customerRows: CUSTOMERS,
    computeSnapshotDate: '2026-07-26',
    usageCrash: null,
    now: NOW,
  });
  assert.match(message.text, /用量暴减 待数据积累 · 低余额 \*\*2\*\* 家/);
  assert.match(message.text, /暴减检测需同月 5 天以上的历史快照/);
});

test('无异常时输出“无”,算力快照晚于 D-2 时列入异常', () => {
  const healthy = buildMorningReportMessage({
    snapshot: {
      ...SNAPSHOT,
      operatingOverviewMetrics: { monthPaceDelta: 2.1 },
      channelRoi: [{ name: '线上', roi: 3.2, warn: false }],
    },
    customerRows: CUSTOMERS,
    computeSnapshotDate: '2026-07-25',
    now: NOW,
  });
  assert.match(healthy.text, /\*\*⚠️ 异常雷达\*\*\n\n- ✅ 今日无异常。/);

  const stale = buildMorningReportMessage({
    snapshot: SNAPSHOT,
    customerRows: [],
    computeSnapshotDate: '2026-07-24',
    now: NOW,
  });
  assert.match(stale.text, /\*\*算力数据未更新\*\*:客户快照停留在 2026-07-24/);
  assert.match(stale.text, /算力客户数据缺失,今日无法给出在险客户清单/);
});

test('提供行业动态时在 AI 点评前渲染 📰 段,未提供则整段省略', () => {
  const withNews = buildMorningReportMessage({
    snapshot: SNAPSHOT,
    customerRows: CUSTOMERS,
    computeSnapshotDate: '2026-07-26',
    industryNews: ['**拼多多·百亿补贴规则调整**:报名门槛变化,建议关注商家咨询量。'],
    aiCommentary: ['**完成率略落后**:建议关注渠道投放。'],
    now: NOW,
  });
  assert.match(withNews.text, /\*\*📰 平台动态与政策\*\*\n\n- \*\*拼多多·百亿补贴规则调整\*\*/);
  assert.ok(withNews.text.indexOf('📰') < withNews.text.indexOf('🧠'));

  const withoutNews = buildMorningReportMessage({
    snapshot: SNAPSHOT,
    customerRows: CUSTOMERS,
    computeSnapshotDate: '2026-07-26',
    now: NOW,
  });
  assert.doesNotMatch(withoutNews.text, /📰/);
});

test('行业动态生成:每平台专属检索位按固定顺序合并,来源日期过滤不误杀进行中活动', async () => {
  const savedKey = process.env.DASHSCOPE_API_KEY;
  process.env.DASHSCOPE_API_KEY = 'test-key';
  try {
    const calls = [];
    const okFetch = async (url, init) => {
      calls.push({ url, init });
      const question = JSON.parse(init.body).messages[1].content;
      let content = '无。';
      if (question.includes('淘宝/天猫')) {
        // 正文含 7月15日(早于 7 天线)但来源日期新鲜:只看来源日期,不得误杀。
        content = '**淘宝**·狂暑季进行中,7月15日至8月5日:夏季大促催付与售后高峰(来源:淘宝官方,2026-07-26)。';
      } else if (question.includes('京东')) {
        // 来源日期超出 7 天线:应被丢弃,该平台位为空。
        content = '**京东**·某旧规则调整:内容(来源:京东公告,2026-06-01)。';
      } else if (question.includes('抖音电商')) {
        content = '**抖音电商**·商品细则修订意见征集:影响客服自动回复配置(来源:规则中心,7月22日)。';
      } else if (question.includes('监管文件')) {
        content = '市场监管总局·反垄断处罚:平台规则或调整(来源:新华网,7月26日)。';
      }
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) };
    };

    const lines = await buildIndustryNews({ now: NOW, fetchImpl: okFetch });
    // 淘宝保留(来源新鲜)、京东被来源日期过滤、拼多多无、抖音保留、政策保留(兜底加粗);顺序固定。
    assert.equal(lines.length, 3);
    assert.match(lines[0], /^\*\*淘宝\*\*·狂暑季进行中/);
    assert.match(lines[1], /^\*\*抖音电商\*\*·商品细则修订/);
    assert.match(lines[2], /^\*\*市场监管总局\*\*·反垄断处罚/);

    const questions = calls.map((call) => JSON.parse(call.init.body).messages[1].content);
    assert.ok(questions.some((q) => q.includes('淘宝/天猫')));
    assert.ok(questions.some((q) => q.includes('拼多多')));
    for (const call of calls) {
      const body = JSON.parse(call.init.body);
      assert.equal(body.enable_search, true);
      assert.equal(body.search_options.forced_search, true);
      assert.match(body.messages[1].content, /今天是 2026-07-27/);
    }

    const none = await buildIndustryNews({
      now: NOW,
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '无。' } }] }) }),
    });
    assert.equal(none, null);

    const failed = await buildIndustryNews({
      now: NOW,
      fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }),
    });
    assert.equal(failed, null);
  } finally {
    if (savedKey != null) process.env.DASHSCOPE_API_KEY = savedKey; else delete process.env.DASHSCOPE_API_KEY;
  }
});

test('提供 AI 点评时渲染 🧠 段并逐条列出', () => {
  const message = buildMorningReportMessage({
    snapshot: SNAPSHOT,
    customerRows: CUSTOMERS,
    computeSnapshotDate: '2026-07-26',
    aiCommentary: ['**完成率略落后**:建议关注代理渠道投放效率。', '**低余额客户集中在启航版**:建议客成分批跟进。'],
    now: NOW,
  });
  assert.match(message.text, /\*\*🧠 AI 点评\*\*/);
  assert.match(message.text, /- \*\*完成率略落后\*\*:建议关注代理渠道投放效率。/);
  assert.match(message.text, /- \*\*低余额客户集中在启航版\*\*:建议客成分批跟进。/);
});

test('AI 点评生成:成功解析多行、无 key 或上游失败时返回 null', async () => {
  const savedKey = process.env.DASHSCOPE_API_KEY;
  const savedAlibaba = process.env.ALIBABA_API_KEY;
  process.env.DASHSCOPE_API_KEY = 'test-key';
  delete process.env.ALIBABA_API_KEY;
  try {
    const calls = [];
    const okFetch = async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: '1. **第一条**:解读。\n- **第二条**:建议。\n\n**第三条**:观察。' } }],
        }),
      };
    };
    const lines = await buildAiCommentary({ snapshot: SNAPSHOT, customerRows: CUSTOMERS, fetchImpl: okFetch });
    assert.deepEqual(lines, ['**第一条**:解读。', '**第二条**:建议。', '**第三条**:观察。']);

    // 请求为非流式,输入含匿名化风险统计(零用量剔除后 3 家),不含客户名或手机号。
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.stream, false);
    assert.equal(body.enable_thinking, false);
    assert.match(body.messages[1].content, /"judged":3/);
    assert.match(body.messages[1].content, /"zeroUsageChurnedExcluded":1/);
    assert.doesNotMatch(body.messages[1].content, /客户乙|13800000002/);

    const failed = await buildAiCommentary({
      snapshot: SNAPSHOT,
      customerRows: CUSTOMERS,
      fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({}) }),
    });
    assert.equal(failed, null);

    delete process.env.DASHSCOPE_API_KEY;
    const noKey = await buildAiCommentary({ snapshot: SNAPSHOT, customerRows: CUSTOMERS, fetchImpl: okFetch });
    assert.equal(noKey, null);
  } finally {
    if (savedKey != null) process.env.DASHSCOPE_API_KEY = savedKey; else delete process.env.DASHSCOPE_API_KEY;
    if (savedAlibaba != null) process.env.ALIBABA_API_KEY = savedAlibaba;
  }
});

test('空快照回落到简报兜底文案,不抛异常', () => {
  const message = buildMorningReportMessage({
    snapshot: {},
    customerRows: [],
    computeSnapshotDate: '2026-07-26',
    now: NOW,
  });
  assert.match(message.text, /当前页面数据已加载，可点击查看经营分析。/);
});

test('加签 URL 携带 timestamp 与 HMAC-SHA256 签名,无 secret 时原样返回', () => {
  const webhookUrl = 'https://oapi.dingtalk.com/robot/send?access_token=abc';
  const secret = 'SEC000test';
  const timestamp = 1769473800000;

  const expected = encodeURIComponent(
    crypto.createHmac('sha256', secret).update(`${timestamp}\n${secret}`).digest('base64'),
  );
  const signed = signDingTalkWebhookUrl(webhookUrl, secret, timestamp);
  assert.equal(signed, `${webhookUrl}&timestamp=${timestamp}&sign=${expected}`);

  assert.equal(signDingTalkWebhookUrl(webhookUrl, '', timestamp), webhookUrl);
});

test('钉钉发送成功校验 errcode,非零与非 200 均抛错', async () => {
  const calls = [];
  const okFetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ errcode: 0, errmsg: 'ok' }) };
  };

  await sendDingTalkMarkdown({
    webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=abc',
    secret: 'SEC000test',
    title: '经营早报 7月27日',
    text: '### 经营早报',
    fetchImpl: okFetch,
    now: NOW,
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /timestamp=\d+&sign=/);
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.msgtype, 'markdown');
  assert.equal(body.markdown.title, '经营早报 7月27日');

  await assert.rejects(
    () => sendDingTalkMarkdown({
      webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=abc',
      title: 't',
      text: 't',
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ errcode: 310000, errmsg: 'keywords not in content' }) }),
    }),
    /310000/,
  );

  await assert.rejects(
    () => sendDingTalkMarkdown({
      webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=abc',
      title: 't',
      text: 't',
      fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }),
    }),
    /HTTP 500/,
  );
});

test('未配置 DINGTALK_WEBHOOK_URL 时定时器跳过并返回 null', () => {
  const saved = process.env.DINGTALK_WEBHOOK_URL;
  delete process.env.DINGTALK_WEBHOOK_URL;
  try {
    assert.equal(hasMorningReportConfig(), false);
    assert.equal(startMorningReportScheduler(), null);
  } finally {
    if (saved != null) process.env.DINGTALK_WEBHOOK_URL = saved;
  }
});
