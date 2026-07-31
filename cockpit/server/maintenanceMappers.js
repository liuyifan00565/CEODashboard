const QUARTER_MONTHS = { q1: ['m01', 'm02', 'm03'], q2: ['m04', 'm05', 'm06'], q3: ['m07', 'm08', 'm09'], q4: ['m10', 'm11', 'm12'] };
const ALL_MONTH_KEYS = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12'];

function monthKeyFromYM(ym) {
  const m = String(ym).slice(5, 7);
  return `m${m}`;
}

function roundWan(yuan) {
  return Math.round((Number(yuan || 0) / 10000) * 100) / 100;
}

// 费比分母统一使用不含税回款：含税回款 ÷ 1.06（增值税率 6%），与看板口径一致。
const EXPENSE_RATIO_VAT_DIVISOR = 1.06;

function expenseRatio(cost, netRecovered) {
  const taxExclusive = Number(netRecovered || 0) / EXPENSE_RATIO_VAT_DIVISOR;
  return taxExclusive ? Math.round((Number(cost || 0) / taxExclusive) * 1000) / 10 : 0;
}

function maintenanceStatus(pct, target) {
  if (!target) return 'unset';
  if (pct >= 120) return 'good';
  if (pct >= 80) return 'warning';
  return 'danger';
}

function targetPeriod(target, actual, targetOpenings = 0, actualOpenings = 0, targetOrders = 0, actualOrders = 0) {
  const t = Math.round(Number(target || 0) * 100) / 100;
  const a = Math.round(Number(actual || 0) * 100) / 100;
  const pct = t ? Math.round((a / t) * 1000) / 10 : 0;
  return {
    target: t,
    actual: a,
    targetOpenings: Math.round(Number(targetOpenings || 0)),
    actualOpenings: Math.round(Number(actualOpenings || 0)),
    targetOrders: Math.round(Number(targetOrders || 0)),
    actualOrders: Math.round(Number(actualOrders || 0)),
    pct,
    status: maintenanceStatus(pct, t),
  };
}

function costPeriod(operations, labor, actual, deals, refund, laborConfigured = false, refundConfigured = false) {
  const o = Math.round(Number(operations || 0) * 100) / 100;
  const l = Math.round(Number(labor || 0) * 100) / 100;
  const totalCost = Math.round((o + l) * 100) / 100;
  const a = Math.round(Number(actual || 0) * 100) / 100;
  const d = Math.round(Number(deals || 0));
  const r = Math.round(Number(refund || 0) * 100) / 100;
  const netRecovered = Math.round((a - r) * 100) / 100;
  return {
    operations: o,
    labor: l,
    laborConfigured: Boolean(laborConfigured),
    totalCost,
    actual: a,
    netRecovered,
    deals: d,
    refund: r,
    refundConfigured: Boolean(refundConfigured),
    costRatio: expenseRatio(totalCost, netRecovered),
  };
}

function buildTargetPeriods(
  monthTarget,
  monthActual,
  monthTargetOpenings,
  monthActualOpenings,
  monthTargetOrders,
  monthActualOrders,
) {
  const periods = {};
  ALL_MONTH_KEYS.forEach((k, i) => {
    periods[k] = targetPeriod(
      monthTarget[i],
      monthActual[i],
      monthTargetOpenings[i],
      monthActualOpenings[i],
      monthTargetOrders[i],
      monthActualOrders[i],
    );
  });
  Object.entries(QUARTER_MONTHS).forEach(([q, keys]) => {
    const t = keys.reduce((s, k) => s + (periods[k].target || 0), 0);
    const a = keys.reduce((s, k) => s + (periods[k].actual || 0), 0);
    const targetOpenings = keys.reduce((s, k) => s + periods[k].targetOpenings, 0);
    const actualOpenings = keys.reduce((s, k) => s + periods[k].actualOpenings, 0);
    const targetOrders = keys.reduce((s, k) => s + periods[k].targetOrders, 0);
    const actualOrders = keys.reduce((s, k) => s + periods[k].actualOrders, 0);
    periods[q] = targetPeriod(t, a, targetOpenings, actualOpenings, targetOrders, actualOrders);
  });
  const tYear = ALL_MONTH_KEYS.reduce((s, k) => s + (periods[k].target || 0), 0);
  const aYear = ALL_MONTH_KEYS.reduce((s, k) => s + (periods[k].actual || 0), 0);
  periods.year = targetPeriod(
    tYear,
    aYear,
    ALL_MONTH_KEYS.reduce((s, k) => s + periods[k].targetOpenings, 0),
    ALL_MONTH_KEYS.reduce((s, k) => s + periods[k].actualOpenings, 0),
    ALL_MONTH_KEYS.reduce((s, k) => s + periods[k].targetOrders, 0),
    ALL_MONTH_KEYS.reduce((s, k) => s + periods[k].actualOrders, 0),
  );
  return periods;
}

function buildCostPeriods(
  monthOperations,
  monthLabor,
  monthActual,
  monthDeals,
  monthRefund = [],
  monthLaborConfigured = [],
  monthRefundConfigured = [],
) {
  const periods = {};
  ALL_MONTH_KEYS.forEach((k, i) => {
    periods[k] = costPeriod(
      monthOperations[i],
      monthLabor[i],
      monthActual[i],
      monthDeals[i],
      monthRefund[i],
      monthLaborConfigured[i],
      monthRefundConfigured[i],
    );
  });
  Object.entries(QUARTER_MONTHS).forEach(([q, keys]) => {
    const o = keys.reduce((s, k) => s + (periods[k].operations || 0), 0);
    const l = keys.reduce((s, k) => s + (periods[k].labor || 0), 0);
    const a = keys.reduce((s, k) => s + (periods[k].actual || 0), 0);
    const d = keys.reduce((s, k) => s + (periods[k].deals || 0), 0);
    const r = keys.reduce((s, k) => s + (periods[k].refund || 0), 0);
    periods[q] = costPeriod(
      o,
      l,
      a,
      d,
      r,
      keys.every((k) => periods[k].laborConfigured),
      keys.every((k) => periods[k].refundConfigured),
    );
  });
  const operationsYear = ALL_MONTH_KEYS.reduce((s, k) => s + (periods[k].operations || 0), 0);
  const laborYear = ALL_MONTH_KEYS.reduce((s, k) => s + (periods[k].labor || 0), 0);
  const aYear = ALL_MONTH_KEYS.reduce((s, k) => s + (periods[k].actual || 0), 0);
  const dYear = ALL_MONTH_KEYS.reduce((s, k) => s + (periods[k].deals || 0), 0);
  const rYear = ALL_MONTH_KEYS.reduce((s, k) => s + (periods[k].refund || 0), 0);
  periods.year = costPeriod(
    operationsYear,
    laborYear,
    aYear,
    dYear,
    rYear,
    ALL_MONTH_KEYS.every((k) => periods[k].laborConfigured),
    ALL_MONTH_KEYS.every((k) => periods[k].refundConfigured),
  );
  return periods;
}

function laborPeriod(cost) {
  return { cost: Math.round(Number(cost || 0) * 100) / 100 };
}

function buildLaborPeriods(monthCosts) {
  const periods = {};
  ALL_MONTH_KEYS.forEach((key, index) => {
    periods[key] = laborPeriod(monthCosts[index]);
  });
  Object.entries(QUARTER_MONTHS).forEach(([quarter, keys]) => {
    periods[quarter] = laborPeriod(keys.reduce((sum, key) => sum + periods[key].cost, 0));
  });
  periods.year = laborPeriod(ALL_MONTH_KEYS.reduce((sum, key) => sum + periods[key].cost, 0));
  return periods;
}

function buildDeptTree(departments, userCountFn) {
  const byId = new Map(departments.map((d) => [d.department_id, { ...d }]));
  const nodes = new Map();
  departments.forEach((d) => {
    nodes.set(d.department_id, {
      id: String(d.department_id),
      name: d.department_name,
      userCount: userCountFn(d.department_id),
      children: [],
    });
  });
  const roots = [];
  departments.forEach((d) => {
    const node = nodes.get(d.department_id);
    if (d.parent_id && byId.has(d.parent_id)) {
      nodes.get(d.parent_id).children.push(node);
    } else {
      roots.push(node);
    }
  });
  if (roots.length === 1) return roots[0];
  return { id: 'all', name: '全部组织', userCount: roots.reduce((s, r) => s + r.userCount, 0), children: roots };
}

export function buildTargetSnapshot({ departments = [], staff = [], targets = [], revenue = [] } = {}) {
  const sales = staff.filter((s) => (
    (s.is_sales === 1 || s.is_sales === true || Number(s.is_sales) === 1)
    && s.department_id != null
    && Number(s.is_enabled) === 1
  ));
  const activeSalesIds = new Set(sales.map((row) => row.staff_id));

  const departmentsById = new Map(departments.map((d) => [d.department_id, d]));
  const childDeptIds = new Map();
  departments.forEach((d) => {
    if (d.parent_id != null && departmentsById.has(d.parent_id)) {
      if (!childDeptIds.has(d.parent_id)) childDeptIds.set(d.parent_id, []);
      childDeptIds.get(d.parent_id).push(d.department_id);
    }
  });

  const targetByDept = new Map();
  targets.forEach((t) => {
    const mk = monthKeyFromYM(t.year_month);
    if (!ALL_MONTH_KEYS.includes(mk)) return;
    if (t.department_id != null && t.staff_id == null) {
      if (!targetByDept.has(t.department_id)) targetByDept.set(t.department_id, {});
      targetByDept.get(t.department_id)[mk] = {
        amount: roundWan(t.target_amount_yuan),
        openings: Number(t.target_opening_count || 0),
        orders: Number(t.target_order_count || 0),
      };
      return;
    }
  });

  const actualByStaff = new Map();
  const actualDetailByDept = new Map();
  const unassignedActual = {};
  const companyPublicActual = {};
  const addActual = (bucket, mk, row) => {
    const current = bucket[mk] || { amount: 0, openings: 0, orders: 0 };
    current.amount += roundWan(row.amt);
    current.openings += Number(row.openings || 0);
    current.orders += Number(row.deals || 0);
    bucket[mk] = current;
  };
  revenue.forEach((r) => {
    const mk = monthKeyFromYM(r.ym);
    if (!ALL_MONTH_KEYS.includes(mk)) return;
    // 事实发生时已带组织归属的，优先保留该历史归属；仅老数据缺组织时回退当前人员组织。
    if (r.department_id != null) {
      if (!actualDetailByDept.has(r.department_id)) actualDetailByDept.set(r.department_id, {});
      const bucket = actualDetailByDept.get(r.department_id);
      addActual(bucket, mk, r);
      return;
    }
    if (r.staff_id != null && activeSalesIds.has(r.staff_id)) {
      if (!actualByStaff.has(r.staff_id)) actualByStaff.set(r.staff_id, {});
      const bucket = actualByStaff.get(r.staff_id);
      addActual(bucket, mk, r);
      return;
    }
    // 人工标注为公司公共的回款：计入公司合计但不落任何部门，与待归属分开呈现。
    if (r.ownership_level === 'company_public') {
      addActual(companyPublicActual, mk, r);
      return;
    }
    addActual(unassignedActual, mk, r);
  });

  const salesByDept = new Map();
  sales.forEach((s) => {
    if (!salesByDept.has(s.department_id)) salesByDept.set(s.department_id, []);
    salesByDept.get(s.department_id).push(s);
  });

  const deptRollupCache = new Map();
  const directTargetSeries = (deptId, metric) => {
    const direct = targetByDept.get(deptId) || {};
    return ALL_MONTH_KEYS.map((mk) => Number(direct[mk]?.[metric] || 0));
  };
  function departmentRollup(deptId) {
    if (deptRollupCache.has(deptId)) return deptRollupCache.get(deptId);
    const directTarget = targetByDept.get(deptId) || {};
    const detailActual = actualDetailByDept.get(deptId) || {};
    const members = salesByDept.get(deptId) || [];
    const childRollups = (childDeptIds.get(deptId) || []).map((id) => departmentRollup(id));

    const metricRollup = (metric, source) => ALL_MONTH_KEYS.map((mk, idx) => {
      if (source === 'target') {
        const childSum = childRollups.reduce((sum, child) => sum + child[metric === 'amount' ? 'target' : metric === 'openings' ? 'targetOpenings' : 'targetOrders'][idx], 0);
        const direct = directTarget[mk];
        const hasDirectTarget = direct != null
          && (Number(direct.amount) !== 0 || Number(direct.openings) !== 0 || Number(direct.orders) !== 0);
        return hasDirectTarget ? Number(direct[metric] || 0) : childSum;
      }
      const staffSum = members.reduce((sum, st) => sum + Number(actualByStaff.get(st.staff_id)?.[mk]?.[metric] || 0), 0);
      const childField = metric === 'amount' ? 'actual' : metric === 'openings' ? 'actualOpenings' : 'actualOrders';
      const childSum = childRollups.reduce((sum, child) => sum + child[childField][idx], 0);
      return Number(detailActual[mk]?.[metric] || 0) + staffSum + childSum;
    });
    const value = {
      target: metricRollup('amount', 'target'),
      targetOpenings: metricRollup('openings', 'target'),
      targetOrders: metricRollup('orders', 'target'),
      actual: metricRollup('amount', 'actual'),
      actualOpenings: metricRollup('openings', 'actual'),
      actualOrders: metricRollup('orders', 'actual'),
    };
    deptRollupCache.set(deptId, value);
    return value;
  }

  const rows = [];
  const rootDepartments = departments.filter((d) => d.parent_id == null || !departmentsById.has(d.parent_id));
  const allTarget = ALL_MONTH_KEYS.map((_, idx) => rootDepartments.reduce((sum, d) => sum + departmentRollup(d.department_id).target[idx], 0));
  const allTargetOpenings = ALL_MONTH_KEYS.map((_, idx) => rootDepartments.reduce((sum, d) => sum + departmentRollup(d.department_id).targetOpenings[idx], 0));
  const allTargetOrders = ALL_MONTH_KEYS.map((_, idx) => rootDepartments.reduce((sum, d) => sum + departmentRollup(d.department_id).targetOrders[idx], 0));
  // 公司实际 = 各部门汇总 + 公司公共 + 待归属。
  const allActual = ALL_MONTH_KEYS.map((mk, idx) => (
    rootDepartments.reduce((sum, d) => sum + departmentRollup(d.department_id).actual[idx], 0)
    + Number(companyPublicActual[mk]?.amount || 0)
    + Number(unassignedActual[mk]?.amount || 0)
  ));
  const allActualOpenings = ALL_MONTH_KEYS.map((mk, idx) => (
    rootDepartments.reduce((sum, d) => sum + departmentRollup(d.department_id).actualOpenings[idx], 0)
    + Number(companyPublicActual[mk]?.openings || 0)
    + Number(unassignedActual[mk]?.openings || 0)
  ));
  const allActualOrders = ALL_MONTH_KEYS.map((mk, idx) => (
    rootDepartments.reduce((sum, d) => sum + departmentRollup(d.department_id).actualOrders[idx], 0)
    + Number(companyPublicActual[mk]?.orders || 0)
    + Number(unassignedActual[mk]?.orders || 0)
  ));
  rows.push({
    id: 'summary-all',
    type: 'department',
    name: '所有组织',
    role: '组织合计',
    periods: buildTargetPeriods(allTarget, allActual, allTargetOpenings, allActualOpenings, allTargetOrders, allActualOrders),
  });

  // 公司公共：人工标注为公司层面的回款（如领导资源牵头），计入公司合计但不落部门。
  const zeroMonths = ALL_MONTH_KEYS.map(() => 0);
  const companyPublicAmounts = ALL_MONTH_KEYS.map((mk) => Number(companyPublicActual[mk]?.amount || 0));
  const companyPublicOpenings = ALL_MONTH_KEYS.map((mk) => Number(companyPublicActual[mk]?.openings || 0));
  const companyPublicOrders = ALL_MONTH_KEYS.map((mk) => Number(companyPublicActual[mk]?.orders || 0));
  const hasCompanyPublic = companyPublicAmounts.some((v) => v !== 0)
    || companyPublicOpenings.some((v) => v !== 0)
    || companyPublicOrders.some((v) => v !== 0);
  if (hasCompanyPublic) {
    rows.push({
      id: 'summary-company-public',
      type: 'department',
      name: '公司公共',
      role: '公司层面业绩',
      periods: buildTargetPeriods(zeroMonths, companyPublicAmounts, zeroMonths, companyPublicOpenings, zeroMonths, companyPublicOrders),
    });
  }

  // 待归属：无法落到任何部门/人员的回款（ownership_level=pending 或历史无归属数据）。
  // 已计入"所有组织"合计（公司实际 = 各部门 + 公司公共 + 待归属），这里单独成行让差额可见、
  // 不再静默消失；行为只读，人工标注归属后自动流回对应部门或公司公共。
  const unassignedAmounts = ALL_MONTH_KEYS.map((mk) => Number(unassignedActual[mk]?.amount || 0));
  const unassignedOpenings = ALL_MONTH_KEYS.map((mk) => Number(unassignedActual[mk]?.openings || 0));
  const unassignedOrders = ALL_MONTH_KEYS.map((mk) => Number(unassignedActual[mk]?.orders || 0));
  const hasUnassigned = unassignedAmounts.some((v) => v !== 0)
    || unassignedOpenings.some((v) => v !== 0)
    || unassignedOrders.some((v) => v !== 0);
  if (hasUnassigned) {
    rows.push({
      id: 'summary-unassigned',
      type: 'department',
      name: '待归属',
      role: '未归属到组织',
      periods: buildTargetPeriods(zeroMonths, unassignedAmounts, zeroMonths, unassignedOpenings, zeroMonths, unassignedOrders),
    });
  }

  departments.forEach((d) => {
    const rollup = departmentRollup(d.department_id);
    rows.push({
      id: `summary-${d.department_id}`,
      type: 'department',
      name: d.department_name,
      role: '组织合计',
      periods: buildTargetPeriods(
        directTargetSeries(d.department_id, 'amount'),
        rollup.actual,
        directTargetSeries(d.department_id, 'openings'),
        rollup.actualOpenings,
        directTargetSeries(d.department_id, 'orders'),
        rollup.actualOrders,
      ),
    });
  });

  // 部门级目标维护：不再生成人员明细行（回款仍按人员汇总进部门 actual）

  const orgTree = buildDeptTree(departments, (deptId) => {
    // 左侧树显示子部门数（不再显示人员数）
    return (childDeptIds.get(deptId) || []).length;
  });

  return { orgTree, rows };
}

export function buildCostSnapshot({ channels = [], costs = [], revenue = [], labor = [] } = {}) {
  const costByChannel = new Map();
  const laborByChannel = new Map();
  const laborConfiguredByChannel = new Map();
  const refundByChannel = new Map();
  const refundConfiguredByChannel = new Map();
  costs.forEach((c) => {
    const mk = monthKeyFromYM(c.year_month);
    if (!ALL_MONTH_KEYS.includes(mk)) return;
    if (!costByChannel.has(c.channel_id)) costByChannel.set(c.channel_id, {});
    if (!laborByChannel.has(c.channel_id)) laborByChannel.set(c.channel_id, {});
    if (!laborConfiguredByChannel.has(c.channel_id)) laborConfiguredByChannel.set(c.channel_id, {});
    if (!refundByChannel.has(c.channel_id)) refundByChannel.set(c.channel_id, {});
    if (!refundConfiguredByChannel.has(c.channel_id)) refundConfiguredByChannel.set(c.channel_id, {});
    costByChannel.get(c.channel_id)[mk] = roundWan(c.operations_amount_yuan);
    laborByChannel.get(c.channel_id)[mk] = roundWan(c.labor_amount_yuan);
    laborConfiguredByChannel.get(c.channel_id)[mk] = c.labor_amount_yuan != null;
    refundByChannel.get(c.channel_id)[mk] = roundWan(c.refund_amount_yuan);
    refundConfiguredByChannel.get(c.channel_id)[mk] = c.refund_configured == null
      ? c.refund_amount_yuan != null
      : Number(c.refund_configured) === 1;
  });
  const actualByChannel = new Map();
  const dealsByChannel = new Map();
  revenue.forEach((r) => {
    const mk = monthKeyFromYM(r.ym);
    if (!ALL_MONTH_KEYS.includes(mk)) return;
    if (!actualByChannel.has(r.channel_id)) actualByChannel.set(r.channel_id, {});
    if (!dealsByChannel.has(r.channel_id)) dealsByChannel.set(r.channel_id, {});
    actualByChannel.get(r.channel_id)[mk] = (actualByChannel.get(r.channel_id)[mk] || 0) + roundWan(r.amt);
    dealsByChannel.get(r.channel_id)[mk] = (dealsByChannel.get(r.channel_id)[mk] || 0) + Number(r.deals || 0);
  });

  const rows = [];
  const sumAllChannels = (valueMap, mk) => [...valueMap.values()]
    .reduce((sum, values) => sum + (values?.[mk] || 0), 0);
  const offlineChannelIds = channels
    .filter((channel) => ['south', 'east'].includes(channel.channel_key) || ['华南线下', '华东线下'].includes(channel.channel_name))
    .map((channel) => channel.channel_id);
  const sumSelectedChannels = (valueMap, channelIds, mk) => channelIds
    .reduce((sum, channelId) => sum + (valueMap.get(channelId)?.[mk] || 0), 0);
  const allCost = ALL_MONTH_KEYS.map((mk) => sumAllChannels(costByChannel, mk));
  const enabledChannelIds = channels.map((channel) => channel.channel_id);
  const channelLabor = ALL_MONTH_KEYS.map((mk) => sumAllChannels(laborByChannel, mk));
  const allLaborConfigured = ALL_MONTH_KEYS.map((mk) => enabledChannelIds.length > 0
    && enabledChannelIds.every((channelId) => Boolean(laborConfiguredByChannel.get(channelId)?.[mk])));
  const allRefund = ALL_MONTH_KEYS.map((mk) => sumAllChannels(refundByChannel, mk));
  const allRefundConfigured = ALL_MONTH_KEYS.map((mk) => [...refundConfiguredByChannel.values()]
    .some((values) => Boolean(values?.[mk])));
  const allActual = ALL_MONTH_KEYS.map((mk) => sumAllChannels(actualByChannel, mk));
  const allDeals = ALL_MONTH_KEYS.map((mk) => sumAllChannels(dealsByChannel, mk));

  const legacySalesByMonth = new Map();
  const marketingByMonth = new Map();
  const deliveryByMonth = new Map();
  labor.forEach((row) => {
    const monthKey = monthKeyFromYM(row.year_month);
    if (!ALL_MONTH_KEYS.includes(monthKey)) return;
    if (String(row.cost_type) === 'sales') {
      legacySalesByMonth.set(monthKey, (legacySalesByMonth.get(monthKey) || 0) + roundWan(row.amount_yuan));
    }
    if (String(row.cost_type) === 'marketing') {
      marketingByMonth.set(monthKey, (marketingByMonth.get(monthKey) || 0) + roundWan(row.amount_yuan));
    }
    if (String(row.cost_type) === 'delivery') {
      deliveryByMonth.set(monthKey, (deliveryByMonth.get(monthKey) || 0) + roundWan(row.amount_yuan));
    }
  });
  const effectiveSalesLabor = ALL_MONTH_KEYS.map((mk, index) => (
    allLaborConfigured[index] ? channelLabor[index] : (legacySalesByMonth.get(mk) || 0)
  ));
  rows.push({
    id: 'summary-all',
    type: 'group',
    name: '全部渠道',
    periods: buildCostPeriods(
      allCost,
      effectiveSalesLabor,
      allActual,
      allDeals,
      allRefund,
      allLaborConfigured,
      allRefundConfigured,
    ),
  });

  if (offlineChannelIds.length > 0) {
    rows.push({
      id: 'offline',
      type: 'group',
      name: '线下',
      parentId: 'summary-all',
      periods: buildCostPeriods(
        ALL_MONTH_KEYS.map((mk) => sumSelectedChannels(costByChannel, offlineChannelIds, mk)),
        ALL_MONTH_KEYS.map((mk) => sumSelectedChannels(laborByChannel, offlineChannelIds, mk)),
        ALL_MONTH_KEYS.map((mk) => sumSelectedChannels(actualByChannel, offlineChannelIds, mk)),
        ALL_MONTH_KEYS.map((mk) => sumSelectedChannels(dealsByChannel, offlineChannelIds, mk)),
        ALL_MONTH_KEYS.map((mk) => sumSelectedChannels(refundByChannel, offlineChannelIds, mk)),
        ALL_MONTH_KEYS.map((mk) => offlineChannelIds.every((channelId) => Boolean(laborConfiguredByChannel.get(channelId)?.[mk]))),
        ALL_MONTH_KEYS.map((mk) => offlineChannelIds.some((channelId) => Boolean(refundConfiguredByChannel.get(channelId)?.[mk]))),
      ),
    });
  }

  channels.forEach((c) => {
    const cb = costByChannel.get(c.channel_id) || {};
    const lb = laborByChannel.get(c.channel_id) || {};
    const laborConfigured = laborConfiguredByChannel.get(c.channel_id) || {};
    const rb = refundByChannel.get(c.channel_id) || {};
    const refundConfigured = refundConfiguredByChannel.get(c.channel_id) || {};
    const ab = actualByChannel.get(c.channel_id) || {};
    const db = dealsByChannel.get(c.channel_id) || {};
    rows.push({
      id: String(c.channel_id),
      type: 'channel',
      name: c.channel_name,
      parentId: offlineChannelIds.includes(c.channel_id) ? 'offline' : 'summary-all',
      periods: buildCostPeriods(
        ALL_MONTH_KEYS.map((mk) => cb[mk] || 0),
        ALL_MONTH_KEYS.map((mk) => lb[mk] || 0),
        ALL_MONTH_KEYS.map((mk) => ab[mk] || 0),
        ALL_MONTH_KEYS.map((mk) => db[mk] || 0),
        ALL_MONTH_KEYS.map((mk) => rb[mk] || 0),
        ALL_MONTH_KEYS.map((mk) => Boolean(laborConfigured[mk])),
        ALL_MONTH_KEYS.map((mk) => Boolean(refundConfigured[mk])),
      ),
    });
  });

  const navChannels = [
    { id: 'all', name: '全部渠道', kind: '全部', parentId: '' },
    ...(offlineChannelIds.length > 0 ? [{ id: 'offline', name: '线下', kind: '合计', parentId: 'all' }] : []),
    ...channels.map((c) => ({
      id: String(c.channel_id),
      name: c.channel_name,
      kind: '明细',
      parentId: offlineChannelIds.includes(c.channel_id) ? 'offline' : (c.parent_id != null ? String(c.parent_id) : 'all'),
      enabled: Number(c.is_enabled) === 1,
    })),
  ];

  const laborRows = [
    {
      id: 'labor-sales',
      costType: 'sales',
      name: '销售部人力成本',
      source: '渠道完整配置后取渠道合计，否则回退历史销售部人力',
      editable: false,
      periods: buildLaborPeriods(effectiveSalesLabor),
    },
    {
      id: 'labor-marketing',
      costType: 'marketing',
      name: '市场部人力成本',
      source: '独立维护',
      editable: true,
      periods: buildLaborPeriods(ALL_MONTH_KEYS.map((key) => marketingByMonth.get(key) || 0)),
    },
    {
      id: 'labor-delivery',
      costType: 'delivery',
      name: '交付部人力成本',
      source: '独立维护',
      editable: true,
      periods: buildLaborPeriods(ALL_MONTH_KEYS.map((key) => deliveryByMonth.get(key) || 0)),
    },
  ];

  return { channels: navChannels, rows, laborRows };
}

function deriveSourceName(s) {
  if (Number(s.is_enabled) === 0) return '历史人员';
  if (Number(s.is_sales) === 1) return 'BI 销售';
  if (Number(s.is_delivery) === 1) return '实施';
  if (Number(s.is_success) === 1) return '客户成功';
  return '人员';
}

export function buildOrgSnapshot({
  departments = [],
  staff = [],
  salesPerformance = [],
  deliveryPerformance = [],
  performanceYear = null,
} = {}) {
  const salesByStaffId = new Map(salesPerformance.map((row) => [String(row.staff_id), row]));
  const deliveryByStaffId = new Map(deliveryPerformance.map((row) => [String(row.staff_id), row]));
  const departs = departments.map((d) => ({
    id: String(d.department_id),
    code: d.department_code || '',
    name: d.department_name,
    parentId: d.parent_id != null ? String(d.parent_id) : '',
    enabled: Number(d.is_enabled) === 1,
  }));
  const users = staff.map((s) => {
    const sales = salesByStaffId.get(String(s.staff_id));
    const delivery = deliveryByStaffId.get(String(s.staff_id));
    return {
      id: String(s.staff_id),
      staffCode: s.staff_code || '',
      name: s.staff_name,
      sourceName: deriveSourceName(s),
      deptId: s.department_id != null ? String(s.department_id) : '',
      isSales: Number(s.is_sales) === 1,
      isDelivery: Number(s.is_delivery) === 1,
      isSuccess: Number(s.is_success) === 1,
      enabled: Number(s.is_enabled) === 1,
      sourceUserId: s.external_bi_user_id || '',
      performanceYear: performanceYear == null ? null : Number(performanceYear),
      salesOrderCount: Number(sales?.sales_order_count || 0),
      salesRecoveredWan: roundWan(sales?.sales_recovered_yuan),
      deliveryOrderCount: Number(delivery?.delivery_order_count || 0),
      deliveryValueWan: roundWan(delivery?.delivery_value_yuan),
    };
  });
  return { departments: departs, users, performanceYear: performanceYear == null ? null : Number(performanceYear) };
}

export function buildDeliverySnapshot({ orders = [], targets = [], engineers = [] } = {}) {
  return {
    summary: {
      orders: orders.map((row) => ({
        deliveryId: String(row.delivery_order_id),
        deliveryCode: String(row.delivery_order_code || ''),
        deliveryDate: String(row.delivery_date || '').slice(0, 10),
        engineerId: String(row.engineer_id),
        engineerName: row.engineer_name || '',
        customerName: row.customer_name || '',
        orderValueWan: roundWan(row.order_price_yuan),
        knowledgebaseConfig: Number(row.knowledge_base_configured) === 1,
      })),
      targets: targets.map((row) => ({
        deliveryTargetId: String(row.delivery_target_id),
        yearMonth: String(row.year_month || ''),
        engineerId: String(row.engineer_id),
        engineerName: row.engineer_name || '',
        targetOrders: Math.round(Number(row.target_count || 0)),
      })),
      engineers: engineers.map((row) => ({
        staffId: String(row.staff_id),
        staffName: row.staff_name || '',
      })),
    },
  };
}

export function buildChannelSnapshot({ channels = [], sources = [] } = {}) {
  const groups = channels.map((c) => ({
    id: String(c.channel_id),
    name: c.channel_name,
    parentId: c.parent_id != null ? String(c.parent_id) : '',
    enabled: Number(c.is_enabled) === 1,
  }));
  const srcs = sources.map((s) => ({
    code: s.source_code,
    name: s.source_name,
    groupId: s.channel_id != null ? String(s.channel_id) : '',
    enabled: Number(s.is_excluded) !== 1,
    excluded: Number(s.is_excluded) === 1,
  }));
  return { groups, sources: srcs };
}
