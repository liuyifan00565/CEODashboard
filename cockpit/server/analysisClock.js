import { chinaReportingDate, chinaToday } from './reportingCutoff.js';

/*
 * 分析时钟：把「今天」「数据截止到哪天」「外部数据最新到哪个月」三件事分开讲清楚。
 *
 * 存在理由（真实事故）：库内 timeProgress 算的是「数据截止日 ÷ 当月天数」，但它被当成「时间进度」呈现。
 * 2026-07-24 数据只到 07-12 时，旧面板报「时间进度 38.7%、完成率 46.8%、超前、大概率达标」，
 * 而真实日历已过 77.4%、只剩 7 天；同时覆盖区间还缺 07-11，近期日均与动量本就不可判。
 * 两个数字都没错，错的是把「数据覆盖」叫成「时间进度」，让 CEO 以为还有大半个月可以动作。
 *
 * 这里只提供「否定用」的边界，不提供任何外部数值：
 * macroDataCeilingMonth 用来拒绝晚于该月的行业数字，但不授权写出该月的任何具体数值。
 */

function pad(n) {
  return String(n).padStart(2, '0');
}

/**
 * 官方月度大盘的「最新可引用月份」。保守推算：
 * 统计局月度数据通常次月 15–18 日发布，邮政局次月中下旬且不预告发布日。
 * 因此本月 20 日之后才认上月，否则只认上上月——宁可少认一个月，也不要授权一个尚未发布的月份。
 * @param {Date} now
 */
export function macroDataCeilingMonth(now) {
  const [y, month, day] = chinaToday(now).split('-').map(Number);
  const m = month - 1; // 0-based
  const back = day >= 20 ? 1 : 2;
  const d = new Date(Date.UTC(y, m - back, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

/**
 * @param {{ month:string|null, asOfDate:string|null, renewalAsOfDate?:string|null }} bounds
 * @param {Date} [now] 注入用于测试；默认取服务端当前时间（不用模型的时间认知——它可能停在两年前）
 */
export function buildAnalysisClock(bounds, now = new Date()) {
  const analysisDate = chinaToday(now);
  const expectedDataDate = chinaReportingDate(now);
  const ceiling = macroDataCeilingMonth(now);
  const ym = bounds?.month || null;

  const clock = {
    今天: analysisDate,
    日级经营数据应更新至: expectedDataDate,
    外部大盘最新可引用月份: ceiling,
    可引用月份的用法: `「${ceiling}」只用于否定、不用于肯定：可据此拒绝任何晚于该月的行业数字；但不得据此写出该月的任何具体数值——凡未随本轮事实一同给出的外部数值，一律不得出现。`,
  };

  if (!ym) return clock;

  const [y, m] = ym.split('-').map(Number);
  const totalDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const analysisMonth = analysisDate.slice(0, 7);
  const inReportMonth = analysisMonth === ym;
  const isFutureMonth = ym > analysisMonth;
  const calendarDay = inReportMonth
    ? Number(analysisDate.slice(8, 10))
    : isFutureMonth
    ? 0
    : totalDays;
  const asOfDay = bounds.asOfDate ? Number(String(bounds.asOfDate).slice(8, 10)) : null;

  clock.报告月 = ym;
  clock.日历进度 = {
    今天是本月第几天: inReportMonth ? calendarDay : null,
    当月天数: totalDays,
    日历进度百分比: +((calendarDay / totalDays) * 100).toFixed(1),
    剩余自然日: Math.max(totalDays - calendarDay, 0),
    说明: isFutureMonth
      ? '报告月尚未开始；日历进度按 0% 计，只能准备目标与计划，不能生成实际回款或达标判断。'
      : inReportMonth
      ? '这是真实的时间进度，用于判断「还剩多少天可以动作」。'
      : '报告月已不是当前月，日历进度按整月计。',
  };

  if (asOfDay != null && !isFutureMonth) {
    const expectedMs = Date.parse(`${expectedDataDate}T00:00:00Z`);
    const asOfMs = Date.parse(`${String(bounds.asOfDate).slice(0, 10)}T00:00:00Z`);
    const lagDays = inReportMonth && Number.isFinite(expectedMs) && Number.isFinite(asOfMs)
      ? Math.max(Math.round((expectedMs - asOfMs) / 86400000), 0)
      : 0;
    clock.数据覆盖 = {
      数据截止日: bounds.asOfDate,
      应更新至: expectedDataDate,
      入库截止位置百分比: +((asOfDay / totalDays) * 100).toFixed(1),
      滞后天数: lagDays,
      说明: '这是「入库截止日位于当月什么位置」，不是完整记录日覆盖率，也不是时间进度；'
        + '覆盖区间内仍可能有缺日，完整记录日数必须另看日级质量字段。两者必须分开讲：'
        + '完成率的分子只包含已入库的天数，拿它去比日历进度会低估；拿它去比数据覆盖进度则会忽略尚未入库的天数。',
    };
    if (lagDays > 0) {
      clock.达标判断前置条件 = `本月已过 ${calendarDay}/${totalDays} 天（${clock.日历进度.日历进度百分比}%），但库内回款只到 ${bounds.asOfDate}，`
        + `有 ${lagDays} 天已发生但尚未入库、金额未知。因此：`
        + `①不得只用「完成率 vs 数据覆盖进度」就下达标结论；`
        + `②必须在结论中明确点出这 ${lagDays} 天的数据缺口；`
        + `③只能给零补录压力情景——只按从明日起到月末的 ${clock.日历进度.剩余自然日} 个完整自然日计算所需日均；`
        + `该情景暂把这 ${lagDays} 天的回款按 0 计入，不是预测或无条件的上下限；`
        + '只有月目标不变且没有新增退款或冲正时，补录正向回款才会降低该情景所需日均。';
    }
  }

  if (bounds.renewalAsOfDate) clock.续费数据截止日 = bounds.renewalAsOfDate;
  return clock;
}
