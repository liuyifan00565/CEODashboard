import { createHash } from 'node:crypto';

import { queryRows } from './db.js';
import {
  CRM_DASHBOARD_CUTOVER_MONTH,
} from './crmDashboardSourcePolicy.js';
import {
  buildDepartmentParentIndex,
  resolveChannelKey,
} from './fxiaokeRevenueMapping.js';

const MONTH_FIELDS = Object.freeze([
  'january_value',
  'february_value',
  'march_value',
  'april_value',
  'may_value',
  'june_value',
  'july_value',
  'august_value',
  'september_value',
  'october_value',
  'november_value',
  'december_value',
]);

const CHANNEL_DEPARTMENT_CODES = Object.freeze({
  online: 'online-sales',
  south: 'south-sales',
  east: 'east-sales',
  agent: 'agent-sales',
});

function referenceId(value) {
  if (Array.isArray(value)) return value[0] == null ? null : String(value[0]);
  if (value && typeof value === 'object') {
    return value.id == null ? null : String(value.id);
  }
  return value == null || value === '' ? null : String(value);
}

function isActiveDepartmentGoal(record) {
  const payload = record?.payload ?? {};
  return payload.life_status === 'normal'
    && String(payload.goal_type) === '1'
    && payload.is_deleted !== true;
}

function hasConfiguredAncestorValue(year, departmentId, field, configuredByYear, parentById) {
  const seen = new Set([departmentId]);
  let current = String(parentById.get(departmentId) ?? '');
  while (current && !seen.has(current)) {
    const ancestorValue = configuredByYear.get(`${year}|${current}`)?.payload?.[field];
    if (ancestorValue != null && ancestorValue !== '') return true;
    seen.add(current);
    current = String(parentById.get(current) ?? '');
  }
  return false;
}

function selectedGoalRule(records, configuredGoalRuleId) {
  if (configuredGoalRuleId) return String(configuredGoalRuleId);
  const ruleIds = new Set(records.map((record) => referenceId(record.payload?.goal_rule_id)).filter(Boolean));
  if (ruleIds.size <= 1) return [...ruleIds][0] ?? null;
  const error = new Error(
    'CRM 返回多个有效目标规则；请配置 FXIAOKE_TARGET_GOAL_RULE_ID，明确经营回款目标规则。',
  );
  error.code = 'CRM_TARGET_RULE_AMBIGUOUS';
  throw error;
}

export function buildCrmTargetRows({
  goalValues,
  departments,
  localDepartments,
  configuredGoalRuleId = null,
  cutoverMonth = CRM_DASHBOARD_CUTOVER_MONTH,
}) {
  const activeGoals = goalValues.filter(isActiveDepartmentGoal);
  const goalRuleId = selectedGoalRule(activeGoals, configuredGoalRuleId);
  const selectedGoals = goalRuleId == null
    ? []
    : activeGoals.filter((record) => referenceId(record.payload?.goal_rule_id) === goalRuleId);
  const parentById = buildDepartmentParentIndex(departments);
  const localByChannel = new Map();
  for (const department of localDepartments) {
    const channelKey = Object.entries(CHANNEL_DEPARTMENT_CODES)
      .find(([, code]) => code === department.department_code)?.[0];
    if (channelKey) localByChannel.set(channelKey, department);
  }

  const configuredByYear = new Map();
  for (const record of selectedGoals) {
    const year = String(record.payload?.fiscal_year ?? '');
    const departmentId = referenceId(record.payload?.check_object_id);
    if (!/^\d{4}$/.test(year) || !departmentId) continue;
    const key = `${year}|${departmentId}`;
    if (configuredByYear.has(key)) {
      const error = new Error(`CRM 目标在 ${year} 年存在重复部门记录，无法确定唯一目标口径。`);
      error.code = 'CRM_TARGET_DUPLICATE_DEPARTMENT';
      throw error;
    }
    configuredByYear.set(key, record);
  }

  const aggregates = new Map();
  const skipped = [];
  for (const [key, record] of configuredByYear) {
    const [year, departmentId] = key.split('|');
    const channelKey = resolveChannelKey(departmentId, parentById);
    const localDepartment = localByChannel.get(channelKey);
    if (!localDepartment) {
      skipped.push({ recordId: record.record_id, reason: '目标部门不属于经营销售渠道' });
      continue;
    }

    MONTH_FIELDS.forEach((field, index) => {
      const rawValue = record.payload?.[field];
      if (rawValue == null || rawValue === '') return;
      const yearMonth = `${year}-${String(index + 1).padStart(2, '0')}`;
      if (yearMonth < cutoverMonth) return;
      if (hasConfiguredAncestorValue(year, departmentId, field, configuredByYear, parentById)) {
        skipped.push({
          recordId: record.record_id,
          reason: `${yearMonth} 上级部门已配置目标，避免父子重复汇总`,
        });
        return;
      }
      const amount = Number(rawValue);
      if (!Number.isFinite(amount) || amount < 0) {
        const error = new Error(`CRM 目标 ${year}-${String(index + 1).padStart(2, '0')} 金额非法。`);
        error.code = 'CRM_TARGET_INVALID_AMOUNT';
        throw error;
      }
      const aggregateKey = `${yearMonth}|${localDepartment.department_id}`;
      const aggregate = aggregates.get(aggregateKey) ?? {
        yearMonth,
        departmentId: localDepartment.department_id,
        channelId: localDepartment.channel_id ?? null,
        amount: 0,
        sourceRecordIds: [],
      };
      aggregate.amount += amount;
      aggregate.sourceRecordIds.push(record.record_id);
      aggregates.set(aggregateKey, aggregate);
    });
  }

  return {
    goalRuleId,
    rows: [...aggregates.values()].sort((a, b) => (
      a.yearMonth.localeCompare(b.yearMonth) || Number(a.departmentId) - Number(b.departmentId)
    )),
    skipped,
  };
}

async function loadActiveCrmRecords(connection, apiName) {
  return queryRows(
    connection,
    `SELECT record_id, payload
     FROM crm_object_record
     WHERE object_api_name = ? AND source_absent_at IS NULL`,
    [apiName],
  );
}

export async function mapCrmTargets(connection, {
  goalRuleId = null,
  cutoverMonth = CRM_DASHBOARD_CUTOVER_MONTH,
} = {}) {
  const [goalValues, departments, localDepartments] = await Promise.all([
    loadActiveCrmRecords(connection, 'GoalValueObj'),
    loadActiveCrmRecords(connection, 'DepartmentObj'),
    queryRows(connection, `
      SELECT department.department_id, department.department_code, channel.channel_id
      FROM dim_department department
      LEFT JOIN dim_channel channel
        ON channel.channel_key = CASE department.department_code
          WHEN 'online-sales' THEN 'online'
          WHEN 'south-sales' THEN 'south'
          WHEN 'east-sales' THEN 'east'
          WHEN 'agent-sales' THEN 'agent'
          ELSE NULL
        END
      WHERE department.department_code IN ('online-sales', 'south-sales', 'east-sales', 'agent-sales')
        AND department.is_enabled = 1
    `),
  ]);
  const built = buildCrmTargetRows({
    goalValues,
    departments,
    localDepartments,
    configuredGoalRuleId: goalRuleId,
    cutoverMonth,
  });

  await connection.execute('DELETE FROM biz_target_monthly WHERE year_month >= ?', [cutoverMonth]);
  for (const row of built.rows) {
    const sourceRowHash = createHash('sha256')
      .update(`crm:GoalValueObj:${built.goalRuleId ?? 'none'}:${row.yearMonth}:${row.departmentId}:${row.sourceRecordIds.sort().join(',')}`)
      .digest('hex');
    await connection.execute(`
      INSERT INTO biz_target_monthly
        (year_month, department_id, staff_id, channel_id, version_id,
         target_amount_yuan, target_opening_count, target_order_count,
         source_system, source_row_hash)
      VALUES (?, ?, NULL, ?, NULL, ?, 0, 0, 'crm', ?)
      ON CONFLICT (year_month, department_target_scope_id) DO UPDATE SET
        channel_id = EXCLUDED.channel_id,
        target_amount_yuan = EXCLUDED.target_amount_yuan,
        target_opening_count = 0,
        target_order_count = 0,
        source_system = 'crm',
        source_row_hash = EXCLUDED.source_row_hash
    `, [row.yearMonth, row.departmentId, row.channelId, row.amount, sourceRowHash]);
  }

  return {
    cutoverMonth,
    goalRuleId: built.goalRuleId,
    mapped: built.rows.length,
    skipped: built.skipped,
    sourceRecordCount: goalValues.length,
  };
}
