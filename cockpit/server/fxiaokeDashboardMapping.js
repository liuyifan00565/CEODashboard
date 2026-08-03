import { withBusinessWriteLock } from './businessWriteLock.js';
import { mapCrmRevenueToOrders } from './fxiaokeRevenueMapping.js';
import { mapCrmTargets } from './fxiaokeTargetMapping.js';

export async function mapCrmDashboardSources(connection, {
  targetGoalRuleId = null,
} = {}) {
  return withBusinessWriteLock(connection, async () => {
    let transactionStarted = false;
    try {
      await connection.beginTransaction();
      transactionStarted = true;
      const revenue = await mapCrmRevenueToOrders(connection);
      const targets = await mapCrmTargets(connection, { goalRuleId: targetGoalRuleId });
      await connection.commit();
      transactionStarted = false;
      return { revenue, targets };
    } catch (error) {
      if (transactionStarted) await connection.rollback();
      throw error;
    }
  });
}
