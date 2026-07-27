// 更新时间: 2026-07-27 CST
// 更新内容: 新增共享客户风险判断的单元测试,锁定与算力页一致的判定口径。
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCustomerRiskProfile,
  BALANCE_COVERAGE_RISK,
  LOW_BALANCE_POINTS,
} from './computeRisk.js';

test('免费版/个人版/试用版不纳入经营判断', () => {
  for (const accountType of ['免费版', '个人版', '试用版']) {
    const profile = buildCustomerRiskProfile({ accountType, usage: 0, balance: 0, averageReplyRate: 10 });
    assert.equal(profile.isJudgementAccount, false);
    assert.equal(profile.isZeroUsage, false);
    assert.equal(profile.isLowBalance, false);
    assert.deepEqual(profile.riskTags, [{ label: '健康使用', tone: 'stable' }]);
  }
});

test('低余额按绝对点数或余额/用量覆盖倍数触发', () => {
  const byPoints = buildCustomerRiskProfile({ accountType: '卓越版', usage: 50000, balance: LOW_BALANCE_POINTS });
  assert.equal(byPoints.isLowBalance, true);

  const byCoverage = buildCustomerRiskProfile({
    accountType: '卓越版',
    usage: 1000000,
    balance: 1000000 * BALANCE_COVERAGE_RISK,
  });
  assert.equal(byCoverage.isLowBalance, true);

  const healthy = buildCustomerRiskProfile({ accountType: '卓越版', usage: 50000, balance: 9000000 });
  assert.equal(healthy.isLowBalance, false);
  assert.equal(healthy.riskTone, 'stable');
});

test('零用量与低用量给出客成激活动作', () => {
  const zero = buildCustomerRiskProfile({ accountType: '启航版', usage: 0, balance: 2000000 });
  assert.equal(zero.isZeroUsage, true);
  assert.equal(zero.action, '客成激活');

  const low = buildCustomerRiskProfile({ accountType: '启航版', usage: 8000, balance: 2000000 });
  assert.equal(low.isZeroUsage, false);
  assert.equal(low.isLowUsage, true);
  assert.equal(low.action, '客成激活');
  assert.deepEqual(low.riskTags[0], { label: '低用量', tone: 'idle' });
});

test('高消耗叠加低余额判为风险并提示销售充值', () => {
  const profile = buildCustomerRiskProfile({ accountType: '定制版', usage: 500000, balance: 900000 });
  assert.equal(profile.isHighUsage, true);
  assert.equal(profile.isLowBalance, true);
  assert.equal(profile.riskTone, 'risk');
  assert.equal(profile.isHighRisk, true);
  assert.equal(profile.action, '销售提醒充值');
});
