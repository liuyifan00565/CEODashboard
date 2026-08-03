/*
 * 更新时间: 2026-08-03 CST
 * 更新内容: 新增 CRM 线索与商机驾驶舱接口；只返回当前仍在 CRM 中的记录，并显式保留金额完整度。
 */
import { createDbConnection, queryRows } from './db.js';
import { sendJson } from './maintenanceImport.js';

const LEAD_STATUS = Object.freeze({
  un_assigned: '未分配',
  un_processed: '待处理',
  transformed: '已转换',
  processed: '跟进中',
  closed: '无效',
});

const LEAD_SOURCE = Object.freeze({
  1: '京麦', 2: '抖音', 3: '获客', 4: '公众号', 5: '小旺神', 6: '小红书',
  7: '视频号', 8: '付费社群', 9: '代理渠道', 10: '微信社群', 11: '福客官网',
  12: '腾讯渠道', 13: '老客户推荐', 14: '销售自拓', 15: '代理商推荐', 16: '朋客推荐',
  other: '其他',
});

const OPPORTUNITY_STAGE = Object.freeze({
  1: '有效建联', 2: '确认需求', 3: '方案报价', 4: '客户试用',
  5: '合同签约', 8: '赢单', 6: '输单', 7: '无效',
});

const OPPORTUNITY_STATUS = Object.freeze({ 1: '进行中', 2: '赢单', 4: '输单', 3: '无效' });
const LIFE_STATUS = Object.freeze({
  ineffective: '未生效', under_review: '审核中', normal: '正常', in_change: '变更中', invalid: '作废',
});

function json(value) {
  if (value && typeof value === 'object') return value;
  try { return JSON.parse(value || '{}'); } catch { return {}; }
}

function text(value) {
  const normalized = String(value ?? '').trim();
  return normalized || null;
}

function dateTime(value) {
  return value ? String(value).slice(0, 19) : null;
}

function referenceName(payload, key, fallback = null) {
  const reference = payload?.[`${key}__r`];
  if (Array.isArray(reference)) return text(reference[0]?.name ?? reference[0]?.deptName) ?? fallback;
  return text(reference?.name ?? reference?.deptName) ?? fallback;
}

function numeric(value) {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function mapRecord(row, accountNames) {
  const payload = json(row.payload);
  const base = {
    id: String(row.record_id),
    name: text(row.name ?? payload.name) ?? '未命名',
    owner: referenceName(payload, 'owner', text(row.owner_name) === '[object Object]' ? null : text(row.owner_name)) ?? '未分配',
    department: referenceName(payload, 'data_own_department') ?? text(row.own_department_id) ?? '未归属',
    lifeStatus: text(row.life_status ?? payload.life_status) ?? 'unknown',
    lifeStatusLabel: LIFE_STATUS[row.life_status ?? payload.life_status] ?? '未知',
    createdAt: dateTime(row.crm_created_at ?? payload.create_time),
    modifiedAt: dateTime(row.crm_modified_at ?? payload.last_modified_time),
  };

  if (row.object_api_name === 'LeadsObj') {
    return {
      ...base,
      type: 'lead',
      status: text(payload.biz_status) ?? 'unknown',
      statusLabel: LEAD_STATUS[payload.biz_status] ?? '未知',
      source: text(payload.source) ?? 'unknown',
      sourceLabel: LEAD_SOURCE[payload.source] ?? '未知来源',
    };
  }

  const accountId = text(payload.account_id);
  return {
    ...base,
    type: 'opportunity',
    customerName: accountId ? accountNames.get(accountId) ?? null : null,
    stage: text(payload.sales_stage) ?? 'unknown',
    stageLabel: OPPORTUNITY_STAGE[payload.sales_stage] ?? '未知阶段',
    status: text(payload.sales_status) ?? 'unknown',
    statusLabel: OPPORTUNITY_STATUS[payload.sales_status] ?? '未知',
    amount: numeric(payload.amount),
    probability: numeric(payload.probability),
    closeDate: text(payload.close_date),
  };
}

function countBy(rows, key, labelKey) {
  const counts = new Map();
  rows.forEach((row) => {
    const value = row[key];
    const label = row[labelKey];
    const current = counts.get(value) ?? { key: value, label, count: 0 };
    current.count += 1;
    counts.set(value, current);
  });
  return [...counts.values()];
}

export function buildCrmPipelineSnapshot(rows) {
  const current = rows.filter((row) => row.source_absent_at == null);
  const accountNames = new Map(
    current.filter((row) => row.object_api_name === 'AccountObj')
      .map((row) => [String(row.record_id), text(row.name) ?? '未命名客户']),
  );
  const records = current
    .filter((row) => row.object_api_name === 'LeadsObj' || row.object_api_name === 'NewOpportunityObj')
    .map((row) => mapRecord(row, accountNames));
  const leads = records.filter((row) => row.type === 'lead');
  const opportunities = records.filter((row) => row.type === 'opportunity');
  const normalLeads = leads.filter((row) => row.lifeStatus === 'normal');
  const normalOpportunities = opportunities.filter((row) => row.lifeStatus === 'normal');
  const activeLeads = normalLeads.filter((row) => ['un_assigned', 'un_processed', 'processed'].includes(row.status));
  const activeOpportunities = normalOpportunities.filter((row) => row.status === '1');
  const wonOpportunities = normalOpportunities.filter((row) => row.status === '2');
  const opportunitiesWithAmount = activeOpportunities.filter((row) => row.amount != null);
  const knownPipelineAmount = opportunitiesWithAmount.reduce((sum, row) => sum + row.amount, 0);
  const ownerMap = new Map();
  activeLeads.forEach((row) => {
    const owner = ownerMap.get(row.owner) ?? { owner: row.owner, leads: 0, opportunities: 0 };
    owner.leads += 1;
    ownerMap.set(row.owner, owner);
  });
  activeOpportunities.forEach((row) => {
    const owner = ownerMap.get(row.owner) ?? { owner: row.owner, leads: 0, opportunities: 0 };
    owner.opportunities += 1;
    ownerMap.set(row.owner, owner);
  });

  return {
    source: '纷享销客 CRM',
    refreshedAt: current.reduce((latest, row) => {
      const value = dateTime(row.synced_at);
      return value && (!latest || value > latest) ? value : latest;
    }, null),
    coverage: {
      firstCreatedAt: records.reduce((first, row) => row.createdAt && (!first || row.createdAt < first) ? row.createdAt : first, null),
      lastCreatedAt: records.reduce((last, row) => row.createdAt && (!last || row.createdAt > last) ? row.createdAt : last, null),
      amountKnown: opportunitiesWithAmount.length,
      amountEligible: activeOpportunities.length,
    },
    kpis: {
      activeLeads: activeLeads.length,
      pendingLeads: activeLeads.filter((row) => row.status === 'un_processed' || row.status === 'un_assigned').length,
      activeOpportunities: activeOpportunities.length,
      wonOpportunities: wonOpportunities.length,
      knownPipelineAmount,
    },
    leadSources: countBy(normalLeads, 'source', 'sourceLabel').sort((a, b) => b.count - a.count),
    opportunityStages: countBy(normalOpportunities, 'stage', 'stageLabel')
      .sort((a, b) => ['1', '2', '3', '4', '5', '8', '6', '7'].indexOf(a.key) - ['1', '2', '3', '4', '5', '8', '6', '7'].indexOf(b.key)),
    ownerWorkload: [...ownerMap.values()].sort((a, b) => (b.leads + b.opportunities) - (a.leads + a.opportunities)),
    leads: leads.sort((a, b) => String(b.modifiedAt).localeCompare(String(a.modifiedAt))),
    opportunities: opportunities.sort((a, b) => String(b.modifiedAt).localeCompare(String(a.modifiedAt))),
  };
}

export async function readCrmPipeline(connection) {
  const rows = await queryRows(connection, `
    SELECT object_api_name, record_id, name, owner_name, own_department_id, life_status,
           crm_created_at, crm_modified_at, payload, synced_at, source_absent_at
    FROM crm_object_record
    WHERE object_api_name IN ('LeadsObj', 'NewOpportunityObj', 'AccountObj')
  `);
  return buildCrmPipelineSnapshot(rows);
}

export async function handleCrmPipelineRequest(req, res, dependencies = {}) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }
  const createConnection = dependencies.createConnection ?? createDbConnection;
  const connection = await createConnection();
  try {
    sendJson(res, 200, await readCrmPipeline(connection));
  } finally {
    await connection.end();
  }
}
