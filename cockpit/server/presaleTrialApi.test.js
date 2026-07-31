/*
 更新时间: 2026-07-16 23:30:00 CST
 更新内容: 回归客户开户/购买字段、意向与购买版本双关联，并锁定未知付款金额不被转换为零。
*/
/*
 更新时间: 2026-07-20 14:20 CST
 更新内容: 覆盖售前试用 API 的当前月可比统计日和历史月完整自然月截止逻辑。
*/
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  chinaReportingDateYMD,
  mapPresaleTrialRows,
  resolvePresaleCutoffs,
} from './presaleTrialApi.js';

const serverSource = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const viteSource = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');

test('registers the presale data route in production and Vite, and no extension route', () => {
  for (const source of [serverSource, viteSource]) {
    assert.match(source, /\/api\/presale-trials/);
    assert.match(source, /handlePresaleTrialDataRequest/);
    assert.match(source, /requireAuth\(handlePresaleTrialDataRequest\)/);
    // 试用延期功能下线，写入接口不应再存在。
    assert.doesNotMatch(source, /presale-trial-extensions/);
    assert.doesNotMatch(source, /handlePresaleTrialExtensionRequest/);
  }
});

test('resolves default month and comparable cutoffs from Beijing D-1 across calendar boundaries', () => {
  const cases = [
    {
      now: '2026-07-16T16:00:00.000Z',
      expected: {
        reportingDate: '2026-07-16', comparableDay: 16,
        currentMonthKey: '2026-07', monthKey: '2026-07', asOfDate: '2026-07-16',
        previousMonthKey: '2026-06', previousAsOfDate: '2026-06-16',
      },
    },
    {
      now: '2026-07-31T16:00:00.000Z',
      expected: {
        reportingDate: '2026-07-31', comparableDay: 31,
        currentMonthKey: '2026-07', monthKey: '2026-07', asOfDate: '2026-07-31',
        previousMonthKey: '2026-06', previousAsOfDate: '2026-06-30',
      },
    },
    {
      now: '2026-12-31T16:00:00.000Z',
      expected: {
        reportingDate: '2026-12-31', comparableDay: 31,
        currentMonthKey: '2026-12', monthKey: '2026-12', asOfDate: '2026-12-31',
        previousMonthKey: '2026-11', previousAsOfDate: '2026-11-30',
      },
    },
  ];
  cases.forEach(({ now, expected }) => {
    const reportingDate = chinaReportingDateYMD(new Date(now));
    assert.deepEqual(resolvePresaleCutoffs(undefined, reportingDate), expected);
  });
});

test('clamps historical month cutoffs and rejects months after the D-1 reporting month', () => {
  assert.equal(resolvePresaleCutoffs('2026-02', '2026-07-31').asOfDate, '2026-02-28');
  assert.deepEqual(resolvePresaleCutoffs('2026-06', '2026-07-19'), {
    reportingDate: '2026-07-19',
    comparableDay: 19,
    currentMonthKey: '2026-07',
    monthKey: '2026-06',
    asOfDate: '2026-06-30',
    previousMonthKey: '2026-05',
    previousAsOfDate: '2026-05-31',
  });
  assert.throws(() => resolvePresaleCutoffs('2026-08', '2026-07-16'), /未来月份/);
});

test('maps decimal prices and groups behavior and assignment histories by trial', () => {
  const [trial] = mapPresaleTrialRows({
    trialRows: [{
      trial_id: 1, trial_code: 'PT-1', customer_code: 'C-1', customer_name: '客户1',
      channel_key: 'east', channel_name: '华东', config_owner_id: 9, config_owner_name: '陈晨',
      version_key: 'qihang', version_name: '启航版', expected_price_yuan: '16800.00', standard_price_yuan: '16800.00',
      account_opened_date: '2025-12-28', purchased_version_key: 'basic', purchased_version_name: '基础版',
      trial_start_date: '2026-01-01', base_expiry_date: '2026-07-20', current_expiry_date: '2026-07-20',
      first_login_at: '2026-01-02 09:00:00', initialization_completed_at: null,
      product_sync_completed_at: null, script_supplement_completed_at: null, trial_completed_at: null,
      deal_at: null, cancelled_at: null, lost_at: null, actual_deal_amount_yuan: '9800.00', status: 'active', data_origin: 'business',
    }],
    behaviorRows: [{ behavior_id: 2, trial_id: 1, behavior_type: 'trial_usage', behavior_at: '2026-07-02 10:00:00', source: 'app' }],
    assignmentRows: [{ assignment_id: 4, trial_id: 1, staff_id: 9, staff_name: '陈晨', channel_key: 'east', channel_name: '华东', assigned_at: '2026-01-01 09:00:00', ended_at: null }],
  });
  assert.equal(trial.expectedPriceWan, 1.68);
  assert.equal(trial.accountOpenedDate, '2025-12-28');
  assert.equal(trial.purchasedVersionKey, 'basic');
  assert.equal(trial.purchasedVersionName, '基础版');
  assert.equal(trial.actualDealAmountWan, 0.98);
  assert.equal(trial.behaviors[0].type, 'trial_usage');
  assert.equal(trial.extensions, undefined);
  assert.equal(trial.assignments[0].staffId, '9');
});

test('reads expected and purchased versions through separate joins', () => {
  const source = readFileSync(new URL('./presaleTrialApi.js', import.meta.url), 'utf8');
  assert.match(source, /LEFT JOIN dim_product_version version ON version\.version_id = t\.expected_version_id/);
  assert.match(source, /LEFT JOIN dim_product_version purchased_version ON purchased_version\.version_id = t\.purchased_version_id/);
  assert.match(source, /purchased_version\.version_key AS purchased_version_key/);
});

test('preserves an unknown payment amount as null', () => {
  const [trial] = mapPresaleTrialRows({
    trialRows: [{
      trial_id: 2,
      trial_code: 'PT-2',
      customer_code: 'C-2',
      customer_name: '客户2',
      channel_key: 'online',
      channel_name: '线上',
      trial_start_date: '2026-07-01',
      base_expiry_date: '2026-07-31',
      actual_deal_amount_yuan: null,
    }],
    behaviorRows: [],
    assignmentRows: [],
  });
  assert.equal(trial.actualDealAmountWan, null);
});


