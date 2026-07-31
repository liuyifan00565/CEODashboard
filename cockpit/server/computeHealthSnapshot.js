// 更新时间: 2026-07-31 CST
// 更新内容: 保存真实的每日积分加权健康分，并只读取同算法版本的上月同期基线。
import { buildComputeHealth, COMPUTE_HEALTH_SCORE_VERSION } from '../src/lib/computeHealth.js';
import { queryRows } from './db.js';
import { loadComputeHealthRowsFromConnection } from './computeHealthDb.js';

function dateOnly(value) {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function positiveInteger(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
}

export function previousMonthComparableDate(value) {
  const source = dateOnly(value);
  const match = source.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';

  const previousMonthIndex = month - 2;
  const previousYear = previousMonthIndex < 0 ? year - 1 : year;
  const normalizedMonthIndex = previousMonthIndex < 0 ? 11 : previousMonthIndex;
  const lastDay = new Date(Date.UTC(previousYear, normalizedMonthIndex + 1, 0)).getUTCDate();
  const comparableDay = Math.min(day, lastDay);
  return [
    previousYear,
    String(normalizedMonthIndex + 1).padStart(2, '0'),
    String(comparableDay).padStart(2, '0'),
  ].join('-');
}

export async function persistCurrentComputeHealthSnapshot(
  connection,
  {
    loadRows = loadComputeHealthRowsFromConnection,
    buildHealth = buildComputeHealth,
    scoreVersion = COMPUTE_HEALTH_SCORE_VERSION,
  } = {},
) {
  const { rows, integrity } = await loadRows(connection);
  const statDate = dateOnly(integrity?.anchorDate);
  if (!statDate || !integrity?.anomalyComplete) {
    return { status: 'skipped', reason: 'incomplete-window', statDate: statDate || null };
  }

  const health = buildHealth(rows, {
    now: new Date(`${statDate}T23:59:59+08:00`),
    digestWindowDays: integrity.digestWindowDays,
  });
  if (!positiveInteger(health.scoredCount)) {
    return { status: 'skipped', reason: 'no-scored-customers', statDate };
  }

  const weightedBalance = Math.round(health.rows.reduce((sum, row) => (
    row.health?.scoreable ? sum + Number(row.balance || 0) : sum
  ), 0));
  if (weightedBalance <= 0) {
    return { status: 'skipped', reason: 'no-score-weight', statDate };
  }

  await connection.execute(`
    INSERT INTO fact_compute_health_daily (
      stat_date, power_weighted_score, scored_count, weighted_balance_points,
      score_version, computed_at
    )
    VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT (stat_date) DO UPDATE SET
      power_weighted_score = EXCLUDED.power_weighted_score,
      scored_count = EXCLUDED.scored_count,
      weighted_balance_points = EXCLUDED.weighted_balance_points,
      score_version = EXCLUDED.score_version,
      computed_at = CURRENT_TIMESTAMP
  `, [
    statDate,
    health.powerWeightedScore,
    health.scoredCount,
    weightedBalance,
    scoreVersion,
  ]);

  return {
    status: 'written',
    statDate,
    powerWeightedScore: health.powerWeightedScore,
    scoredCount: health.scoredCount,
    weightedBalancePoints: weightedBalance,
    scoreVersion,
  };
}

export async function loadComputeHealthComparison(
  connection,
  {
    asOfDate,
    scoreVersion = COMPUTE_HEALTH_SCORE_VERSION,
  } = {},
) {
  const normalizedAsOfDate = dateOnly(asOfDate);
  const baselineDate = previousMonthComparableDate(normalizedAsOfDate);
  if (!normalizedAsOfDate || !baselineDate) return null;

  const rows = await queryRows(connection, `
    SELECT
      stat_date AS "baselineDate",
      power_weighted_score AS "baselineScore",
      score_version AS "scoreVersion"
    FROM fact_compute_health_daily
    WHERE stat_date = ? AND score_version = ?
    LIMIT 1
  `, [baselineDate, scoreVersion]);
  if (!rows.length) return null;

  return {
    asOfDate: normalizedAsOfDate,
    baselineDate: dateOnly(rows[0].baselineDate),
    baselineScore: Number(rows[0].baselineScore),
    scoreVersion: Number(rows[0].scoreVersion),
  };
}
