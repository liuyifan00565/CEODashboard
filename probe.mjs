import { createDbConnection } from './cockpit/server/db.js';
import { readPresaleTrialPayload } from './cockpit/server/presaleTrialApi.js';
import { buildPresaleTrialSnapshot, DEFAULT_PRESALE_TRIAL_MONTH } from './cockpit/src/data/presaleTrialDelivery.js';

console.log('默认月份 =', DEFAULT_PRESALE_TRIAL_MONTH);
const conn = await createDbConnection();
for (const month of [undefined, '2026-06']) {
  const p = await readPresaleTrialPayload(conn, { monthKey: month });
  const s = buildPresaleTrialSnapshot(p);
  const ring = (s.conversionVersionBreakdown || []).reduce((n, r) => n + r.count, 0);
  console.log(`--- ${p.monthKey} (asOf ${p.asOfDate})`);
  console.log('  当前试用 =', s.kpis.currentTrials, '| 当月开通 =', s.kpis.currentMonthActiveTrials, '| 环图合计 =', s.distribution.reduce((n,c)=>n+c.count,0));
  console.log('  成交版本占比(conversionEvents) =', ring, JSON.stringify(s.conversionVersionBreakdown));
  console.log('  完成成交用户(Excel) =', s.kpis.convertedCustomers, '| 转化率 =', s.kpis.conversionRate, '| 平均周期 =', s.kpis.averageTrialDays, '| 新开试用 =', s.kpis.newTrials);
}
await conn.end();
