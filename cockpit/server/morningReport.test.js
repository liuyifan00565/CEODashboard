// 更新时间: 2026-07-27 CST
// 更新内容: 新增钉钉经营早报单元测试——消息拼装口径、异常项规则、加签 URL、
//          发送错误处理与未配置时定时器跳过。
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import {
  buildMorningReportMessage,
  hasMorningReportConfig,
  sendDingTalkMarkdown,
  signDingTalkWebhookUrl,
  startMorningReportScheduler,
} from './morningReport.js';

// 2026-07-27 08:30 北京时间。
const NOW = new Date('2026-07-27T00:30:00Z');

const SNAPSHOT = {
  meta: { monthLabel: '7月', businessAsOfDate: '2026-07-26' },
  kpi: { monthRecovered: 812.5, monthTarget: 1000 },
  kpiDerived: { monthCompletion: 81.3 },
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

test('早报消息包含简报、异常项与在险客户三段,并与页面口径一致', () => {
  const message = buildMorningReportMessage({
    snapshot: SNAPSHOT,
    customerRows: CUSTOMERS,
    computeSnapshotDate: '2026-07-26',
    now: NOW,
  });

  assert.equal(message.title, '经营早报 7月27日');
  assert.match(message.text, /### 经营早报 · 7月27日/);
  assert.match(message.text, /数据截止 2026-07-26/);
  assert.match(message.text, /7月回款 812\.5 万，目标 1000 万，完成率 81\.3%/);
  assert.match(message.text, /本月回款完成率 81\.3%,落后时间进度 5\.4 个百分点/);
  assert.match(message.text, /渠道 ROI 低于 2:代理 1\.6/);
  assert.doesNotMatch(message.text, /线上 3\.2/);
  // 试用版不纳入判断:4 家入判,低余额 2(甲/乙)、零用量 1(丙)、低用量 1(丁)。
  assert.match(message.text, /低余额 2 家、零用量 1 家、低用量 1 家\(共 4 家纳入判断\)/);
  // 低余额按余额升序:乙(32 万点)在前,甲(90 万点)在后。
  assert.match(message.text, /低余额第 1:客户乙\(启航版\)余额 32 万点/);
  assert.match(message.text, /低余额第 2:客户甲\(卓越版\)余额 90 万点,销售提醒充值/);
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
  assert.match(healthy.text, /\*\*二、异常项\*\*\n\n- 无。/);

  const stale = buildMorningReportMessage({
    snapshot: SNAPSHOT,
    customerRows: [],
    computeSnapshotDate: '2026-07-24',
    now: NOW,
  });
  assert.match(stale.text, /算力客户数据未更新,快照仍停留在 2026-07-24/);
  assert.match(stale.text, /算力客户数据缺失,今日无法给出在险客户清单/);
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
