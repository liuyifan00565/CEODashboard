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
  applyTrialExtension,
  chinaReportingDateYMD,
  mapPresaleTrialRows,
  resolvePresaleCutoffs,
  resolveAuthenticatedActor,
  validateExtensionPayload,
} from './presaleTrialApi.js';

const serverSource = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const viteSource = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');

test('registers the same presale data and extension routes in production and Vite', () => {
  for (const source of [serverSource, viteSource]) {
    assert.match(source, /\/api\/presale-trials/);
    assert.match(source, /handlePresaleTrialDataRequest/);
    assert.match(source, /requireAuth\(handlePresaleTrialDataRequest\)/);
    assert.match(source, /\/api\/presale-trial-extensions/);
    assert.match(source, /handlePresaleTrialExtensionRequest/);
    assert.match(source, /requireWriteBusinessData\(handlePresaleTrialExtensionRequest\)/);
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

test('maps decimal prices and groups behavior, extension and assignment histories by trial', () => {
  const [trial] = mapPresaleTrialRows({
    trialRows: [{
      trial_id: 1, trial_code: 'PT-1', customer_code: 'C-1', customer_name: '客户1',
      channel_key: 'east', channel_name: '华东', config_owner_id: 9, config_owner_name: '陈晨',
      version_key: 'qihang', version_name: '启航版', expected_price_yuan: '16800.00', standard_price_yuan: '16800.00',
      account_opened_date: '2025-12-28', purchased_version_key: 'basic', purchased_version_name: '基础版',
      trial_start_date: '2026-01-01', base_expiry_date: '2026-07-20', current_expiry_date: '2026-07-27',
      total_extension_days: 7, first_login_at: '2026-01-02 09:00:00', initialization_completed_at: null,
      product_sync_completed_at: null, script_supplement_completed_at: null, trial_completed_at: null,
      deal_at: null, cancelled_at: null, lost_at: null, actual_deal_amount_yuan: '9800.00', status: 'active', data_origin: 'business',
    }],
    behaviorRows: [{ behavior_id: 2, trial_id: 1, behavior_type: 'trial_usage', behavior_at: '2026-07-02 10:00:00', source: 'app' }],
    extensionRows: [{ extension_id: 3, trial_id: 1, additional_days: 7, previous_expiry_date: '2026-07-20', new_expiry_date: '2026-07-27', reason: '复测', approved_at: '2026-07-10 10:00:00', request_key: 'request-1' }],
    assignmentRows: [{ assignment_id: 4, trial_id: 1, staff_id: 9, staff_name: '陈晨', channel_key: 'east', channel_name: '华东', assigned_at: '2026-01-01 09:00:00', ended_at: null }],
  });
  assert.equal(trial.expectedPriceWan, 1.68);
  assert.equal(trial.accountOpenedDate, '2025-12-28');
  assert.equal(trial.purchasedVersionKey, 'basic');
  assert.equal(trial.purchasedVersionName, '基础版');
  assert.equal(trial.actualDealAmountWan, 0.98);
  assert.equal(trial.behaviors[0].type, 'trial_usage');
  assert.equal(trial.extensions[0].additionalDays, 7);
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
    extensionRows: [],
    assignmentRows: [],
  });
  assert.equal(trial.actualDealAmountWan, null);
});

test('validates extension identifiers, day range and idempotency key', () => {
  assert.deepEqual(validateExtensionPayload({
    trialId: '12', additionalDays: 7, requestKey: 'trial-extension:abc12345', reason: '客户复测', actor: '测试员',
  }), {
    trialId: 12,
    additionalDays: 7,
    requestKey: 'trial-extension:abc12345',
    reason: '客户复测',
  });
  assert.throws(() => validateExtensionPayload({ trialId: 1, additionalDays: 0, requestKey: 'trial-extension:abc12345' }), /1–365/);
  assert.throws(() => validateExtensionPayload({ trialId: 1, additionalDays: 7, requestKey: 'short' }), /幂等键/);
});

test('derives extension audit identity only from the authenticated user', () => {
  assert.equal(resolveAuthenticatedActor({ displayName: ' 数据管理员 ', username: 'admin' }), '数据管理员');
  assert.equal(resolveAuthenticatedActor({ displayName: '   ', username: 'admin' }), 'admin');
  assert.equal(resolveAuthenticatedActor({ username: 'admin' }), 'admin');
  assert.throws(() => resolveAuthenticatedActor(null), /缺少已登录操作人/);
});

function fakeConnection({ status = 'active', existing = null, lockAcquired = true } = {}) {
  const calls = [];
  return {
    calls,
    async beginTransaction() { calls.push(['begin']); },
    async commit() { calls.push(['commit']); },
    async rollback() { calls.push(['rollback']); },
    async execute(sql, params) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      calls.push([normalized, params]);
      if (normalized.includes('GET_LOCK')) return [[{ acquired: lockAcquired ? 1 : 0 }]];
      if (normalized.includes('RELEASE_LOCK')) return [[{ released: 1 }]];
      if (sql.includes('FROM fact_presale_trial') && sql.includes('FOR UPDATE')) {
        return [[{ trial_id: 12, status, current_expiry_date: '2026-07-20', total_extension_days: 3 }]];
      }
      if (sql.includes('WHERE extension.request_key')) return [existing ? [existing] : []];
      return [{ affectedRows: 1 }];
    },
  };
}

test('writes extension ledger and accumulated expiry in one transaction', async () => {
  const connection = fakeConnection();
  const result = await applyTrialExtension(connection, {
    trialId: 12,
    additionalDays: 7,
    requestKey: 'trial-extension:abc12345',
    reason: '客户复测',
  }, '认证管理员');
  assert.deepEqual(result, {
    trialId: '12',
    additionalDays: 7,
    totalExtensionDays: 10,
    previousExpiryDate: '2026-07-20',
    expiryDate: '2026-07-27',
    requestKey: 'trial-extension:abc12345',
    idempotent: false,
  });
  assert.ok(connection.calls.some(([sql]) => String(sql).includes('INSERT INTO fact_presale_trial_extension')));
  const insertCall = connection.calls.find(([sql]) => String(sql).includes('INSERT INTO fact_presale_trial_extension'));
  assert.deepEqual(insertCall[1].slice(5, 8), ['认证管理员', '认证管理员', '认证管理员']);
  assert.ok(connection.calls.some(([sql]) => String(sql).includes('UPDATE fact_presale_trial')));
  assert.match(connection.calls[0][0], /GET_LOCK/);
  assert.equal(connection.calls[1][0], 'begin');
  assert.equal(connection.calls.at(-2)[0], 'commit');
  assert.match(connection.calls.at(-1)[0], /RELEASE_LOCK/);
});

test('returns an existing idempotent extension and rolls back inactive trials', async () => {
  const existingConnection = fakeConnection({
    existing: {
      trial_id: 12, additional_days: 7, total_extension_days: 10,
      previous_expiry_date: '2026-07-20', new_expiry_date: '2026-07-27', request_key: 'trial-extension:abc12345',
    },
  });
  const existing = await applyTrialExtension(existingConnection, {
    trialId: 12, additionalDays: 7, requestKey: 'trial-extension:abc12345',
  }, '认证管理员');
  assert.equal(existing.idempotent, true);
  assert.equal(existingConnection.calls.at(-2)[0], 'commit');
  assert.match(existingConnection.calls.at(-1)[0], /RELEASE_LOCK/);

  const conflictingConnection = fakeConnection({
    existing: {
      trial_id: 12, additional_days: 14, total_extension_days: 17,
      previous_expiry_date: '2026-07-20', new_expiry_date: '2026-08-03', request_key: 'trial-extension:abc12345',
    },
  });
  await assert.rejects(() => applyTrialExtension(conflictingConnection, {
    trialId: 12, additionalDays: 7, requestKey: 'trial-extension:abc12345',
  }, '认证管理员'), /已绑定其他参数/);
  assert.equal(conflictingConnection.calls.at(-2)[0], 'rollback');
  assert.match(conflictingConnection.calls.at(-1)[0], /RELEASE_LOCK/);

  const inactiveConnection = fakeConnection({ status: 'won' });
  await assert.rejects(() => applyTrialExtension(inactiveConnection, {
    trialId: 12, additionalDays: 7, requestKey: 'trial-extension:new-12345',
  }, '认证管理员'), /当前仍在进行/);
  assert.equal(inactiveConnection.calls.at(-2)[0], 'rollback');
  assert.match(inactiveConnection.calls.at(-1)[0], /RELEASE_LOCK/);
});

test('rejects a trial extension with 409 before opening a transaction when the business write lock is busy', async () => {
  const connection = fakeConnection({ lockAcquired: false });
  await assert.rejects(
    applyTrialExtension(connection, {
      trialId: 12,
      additionalDays: 7,
      requestKey: 'trial-extension:locked-1',
    }, '认证管理员'),
    (error) => error.code === 'BUSINESS_WRITE_LOCKED' && error.statusCode === 409,
  );
  assert.equal(connection.calls.some(([event]) => event === 'begin'), false);
  assert.equal(connection.calls.some(([sql]) => String(sql).includes('RELEASE_LOCK')), false);
});
