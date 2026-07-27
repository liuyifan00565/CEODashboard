/*
 更新时间: 2026-07-27 CST
 更新内容: 客户风险判断从算力页下沉为共享模块——低余额/低用量/零用量/高消耗/低回复
          的阈值与判定逻辑保持原口径不变,供算力页表格与钉钉早报推送共用,
          避免页面与推送各自维护一套在险客户口径。
*/
export const JUDGEMENT_EXCLUDED_ACCOUNT_TYPES = ['免费版', '个人版', '试用版'];
export const LOW_REPLY_RATE = 60;
export const LOW_BALANCE_POINTS = 1000000;
export const LOW_USAGE_POINTS = 10000;
export const HIGH_USAGE_POINTS = 400000;
export const BALANCE_COVERAGE_RISK = 3;

export function buildCustomerRiskProfile(row) {
  const usage = Number(row.usage) || 0;
  const balance = Number(row.balance) || 0;
  const replyRate = Number(row.averageReplyRate) || 0;
  const judgementAccount = !JUDGEMENT_EXCLUDED_ACCOUNT_TYPES.some((type) => String(row.accountType || '').includes(type));
  const lowBalance = judgementAccount && usage > 0 && (balance <= LOW_BALANCE_POINTS || balance / usage <= BALANCE_COVERAGE_RISK);
  const lowUsage = judgementAccount && usage <= LOW_USAGE_POINTS;
  const highUsage = judgementAccount && usage >= HIGH_USAGE_POINTS;
  const lowReply = judgementAccount && replyRate > 0 && replyRate < LOW_REPLY_RATE;
  const zeroUsage = judgementAccount && usage <= 0;
  const riskTags = [];

  if (zeroUsage) riskTags.push({ label: '零用量', tone: 'idle' });
  if (lowUsage && !zeroUsage) riskTags.push({ label: '低用量', tone: 'idle' });
  if (highUsage) riskTags.push({ label: '高消耗', tone: 'warn' });
  if (lowBalance) riskTags.push({ label: '低余额', tone: 'risk' });
  if (lowReply) riskTags.push({ label: '低回复', tone: 'warn' });

  const riskScore = [zeroUsage, highUsage, lowBalance, lowReply].filter(Boolean).length;
  const riskTone = riskScore >= 2 || (highUsage && lowBalance) ? 'risk' : riskScore === 1 ? 'warn' : 'stable';
  let action = '保持观察';

  if (zeroUsage) {
    action = '客成激活';
  } else if (lowUsage) {
    action = '客成激活';
  } else if (highUsage && lowBalance) {
    action = '销售提醒充值';
  } else if (lowReply) {
    action = '客成排查配置';
  } else if (highUsage) {
    action = '复盘高价值场景';
  } else if (lowBalance) {
    action = '余额预警跟进';
  }

  return {
    riskTags: riskTags.length ? riskTags : [{ label: '健康使用', tone: 'stable' }],
    riskTone,
    action,
    isHighRisk: riskTone === 'risk',
    isLowBalance: lowBalance,
    isLowUsage: lowUsage,
    isLowReply: lowReply,
    isHighUsage: highUsage,
    isZeroUsage: zeroUsage,
    isJudgementAccount: judgementAccount,
  };
}
