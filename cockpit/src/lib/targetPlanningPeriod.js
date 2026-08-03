function reportingParts(reportingDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(reportingDate || ''));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || month < 1 || month > 12) return null;
  return { year, month };
}

function selectedYearNumber(selectedYear) {
  const year = Number(selectedYear);
  return Number.isInteger(year) ? year : 0;
}

export const CRM_TARGET_CUTOVER_MONTH = '2026-08';

function isCrmOwnedPeriod(year, month) {
  return year > 0 && month > 0
    && `${year}-${String(month).padStart(2, '0')}` >= CRM_TARGET_CUTOVER_MONTH;
}

const SUMMARY_MONTHS = Object.freeze({
  q1: [1, 2, 3],
  q2: [4, 5, 6],
  q3: [7, 8, 9],
  q4: [10, 11, 12],
  year: Array.from({ length: 12 }, (_, index) => index + 1),
});

function phaseForMonths(months, selected, reporting) {
  if (selected < reporting.year) return 'happened';
  if (selected > reporting.year) return 'future';
  const phases = months.map((month) => (
    month < reporting.month ? 'happened' : month > reporting.month ? 'future' : 'current'
  ));
  if (phases.every((phase) => phase === 'happened')) return 'happened';
  if (phases.every((phase) => phase === 'future')) return 'future';
  return 'summary';
}

/**
 * 给目标维护列增加“已发生 / 当前 / 未来”语义。
 * 季度和全年列仍是汇总列，不承载月度事实或未来计划输入。
 */
export function buildTargetPlanningColumns(periodColumns = [], { selectedYear, reportingDate } = {}) {
  const selected = selectedYearNumber(selectedYear);
  const reporting = reportingParts(reportingDate);

  return periodColumns.map((column) => {
    if (!reporting || !selected) {
      return {
        ...column,
        targetPhase: column?.month ? 'happened' : 'summary',
        targetCurrentMonth: false,
        targetCrmOwned: column?.month ? isCrmOwnedPeriod(selected, column.month) : false,
      };
    }

    if (!column?.month) {
      const summaryMonths = SUMMARY_MONTHS[column?.key];
      return {
        ...column,
        targetPhase: summaryMonths ? phaseForMonths(summaryMonths, selected, reporting) : 'summary',
        targetCurrentMonth: false,
        targetCrmOwned: Boolean(summaryMonths?.some((month) => isCrmOwnedPeriod(selected, month))),
      };
    }

    let targetPhase = 'current';
    if (selected < reporting.year || (selected === reporting.year && column.month < reporting.month)) {
      targetPhase = 'happened';
    } else if (selected > reporting.year || (selected === reporting.year && column.month > reporting.month)) {
      targetPhase = 'future';
    }

    return {
      ...column,
      targetPhase,
      targetCurrentMonth: targetPhase === 'current',
      targetCrmOwned: isCrmOwnedPeriod(selected, column.month),
    };
  });
}

export function describeFuturePlanningWindow(columns = [], selectedYear) {
  const year = selectedYearNumber(selectedYear);
  const futureMonths = columns
    .filter((column) => column?.targetPhase === 'future' && column?.month)
    .map((column) => Number(column.month))
    .filter((month) => month >= 1 && month <= 12)
    .sort((left, right) => left - right);

  if (!futureMonths.length || !year) return '暂无未来月份';
  if (futureMonths.length === 12 && futureMonths[0] === 1 && futureMonths.at(-1) === 12) {
    return `${year}年全年`;
  }

  const first = futureMonths[0];
  const last = futureMonths.at(-1);
  return first === last ? `${year}年${first}月` : `${year}年${first}月—${last}月`;
}
