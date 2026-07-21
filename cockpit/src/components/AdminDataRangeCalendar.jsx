import { useMemo, useState } from 'react';
import {
  applyAdminDataClearDate,
  buildAdminDataClearCalendarDays,
  shiftAdminDataClearMonth,
} from '../lib/adminDataClearSchema';

function currentBeijingMonth() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit',
  }).format(new Date()).slice(0, 7);
}

function calendarDayClass(day, value) {
  const classes = ['adm-clear-calendar__day'];
  if (!day.inMonth) classes.push('is-outside');
  if (value.startDate && value.endDate && day.date > value.startDate && day.date < value.endDate) classes.push('is-in-range');
  if (day.date === value.startDate) classes.push('is-start');
  if (day.date === value.endDate) classes.push('is-end');
  return classes.join(' ');
}

export default function AdminDataRangeCalendar({ value, onChange, disabled = false }) {
  const [visibleMonth, setVisibleMonth] = useState(() => value.startDate?.slice(0, 7) || currentBeijingMonth());
  const days = useMemo(() => buildAdminDataClearCalendarDays(visibleMonth), [visibleMonth]);

  return (
    <article className="adm-clear-card adm-clear-calendar" aria-labelledby="admin-clear-calendar-title">
      <header className="adm-clear-card__head">
        <div>
          <h4 id="admin-clear-calendar-title">选择删除日期</h4>
          <p>选择连续的开始日期和结束日期</p>
        </div>
        <div className="adm-clear-calendar__nav">
          <button type="button" aria-label="上一个月" onClick={() => setVisibleMonth((month) => shiftAdminDataClearMonth(month, -1))}>‹</button>
          <strong>{visibleMonth.replace('-', ' 年 ')} 月</strong>
          <button type="button" aria-label="下一个月" onClick={() => setVisibleMonth((month) => shiftAdminDataClearMonth(month, 1))}>›</button>
        </div>
      </header>
      <div className="adm-clear-calendar__weekdays" aria-hidden="true">
        {['一', '二', '三', '四', '五', '六', '日'].map((day) => <span key={day}>{day}</span>)}
      </div>
      <div className="adm-clear-calendar__grid" role="grid">
        {days.map((day) => (
          <button
            key={day.date}
            type="button"
            className={calendarDayClass(day, value)}
            aria-label={day.date}
            aria-pressed={day.date === value.startDate || day.date === value.endDate}
            disabled={disabled}
            onClick={() => onChange(applyAdminDataClearDate(value, day.date))}
          >{day.day}</button>
        ))}
      </div>
      <p className="adm-clear-calendar__range">
        {value.startDate && value.endDate
          ? `${value.startDate} 至 ${value.endDate}`
          : value.startDate ? `${value.startDate} 至 请选择结束日期` : '请选择开始日期和结束日期'}
      </p>
    </article>
  );
}
