import {ChevronLeft, ChevronRight} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import CustomSelect from '../../CustomSelect/CustomSelect';
import {calendarDays, clampDate, localDay, monthKey} from './calendarDays';
import {weekdayColor} from './formatCalendarDate';
import './MonthCalendar.css';

interface MonthCalendarProps {
    month: string;
    value: string;
    min?: string;
    max?: string;
    marked?: ReadonlySet<string>;
    onMonthChange: (month: string) => void;
    onChange: (value: string) => void;
}

export default function MonthCalendar({month, value, min, max, marked, onMonthChange, onChange}: MonthCalendarProps) {
    const {t, i18n} = useTranslation('main');
    const locale = i18n.language;
    const year = Number(month.slice(0, 4));
    const monthIndex = Number(month.slice(5)) - 1;
    const minMonth = min?.slice(0, 7);
    const maxMonth = max?.slice(0, 7);
    const firstYear = minMonth ? Number(minMonth.slice(0, 4)) : year - 10;
    const lastYear = maxMonth ? Number(maxMonth.slice(0, 4)) : year + 10;
    const previous = monthKey(year, monthIndex - 1);
    const next = monthKey(year, monthIndex + 1);
    const changeMonth = (target: string) => onMonthChange(clampDate(target, minMonth, maxMonth));
    const weekday = new Intl.DateTimeFormat(locale, {weekday: 'short', timeZone: 'UTC'});
    const monthName = new Intl.DateTimeFormat(locale, {month: 'long', timeZone: 'UTC'});
    const fullDate = new Intl.DateTimeFormat(locale, {dateStyle: 'full', timeZone: 'UTC'});
    const days = calendarDays(month);
    const today = localDay();

    return <>
        <div className="date-calendar-header">
            <button type="button" aria-label={t('stockAnalysis.discussion.previousMonth')} disabled={!!minMonth && previous < minMonth}
                onClick={() => changeMonth(previous)}><ChevronLeft size={16}/></button>
            <CustomSelect value={String(year)} ariaLabel={t('stockAnalysis.discussion.calendarYear')}
                options={Array.from({length: lastYear - firstYear + 1}, (_, i) => {
                    const label = String(firstYear + i);
                    return {value: label, label};
                })} onChange={item => changeMonth(monthKey(Number(item), monthIndex))}/>
            <CustomSelect value={String(monthIndex)} ariaLabel={t('stockAnalysis.discussion.calendarMonth')}
                options={Array.from({length: 12}, (_, index) => {
                    const key = monthKey(year, index);
                    return {value: String(index), label: monthName.format(Date.parse(key + '-01')),
                        disabled: clampDate(key, minMonth, maxMonth) !== key};
                })} onChange={item => changeMonth(monthKey(year, Number(item)))}/>
            <button type="button" aria-label={t('stockAnalysis.discussion.nextMonth')} disabled={!!maxMonth && next > maxMonth}
                onClick={() => changeMonth(next)}><ChevronRight size={16}/></button>
        </div>
        <div className="date-calendar-grid">
            {days.slice(0, 7).map((day, i) => <span key={i} className="date-calendar-weekday"
                style={{color: weekdayColor(i, locale)}}>{weekday.format(Date.parse(day))}</span>)}
            {days.map((day, i) => <button type="button" key={day} aria-label={fullDate.format(Date.parse(day))}
                data-day={day} aria-pressed={day === value} aria-current={day === today ? 'date' : undefined}
                data-outside-month={!day.startsWith(month)} data-marked={marked?.has(day)}
                style={{color: day === value ? undefined : weekdayColor(i % 7, locale)}}
                disabled={day !== clampDate(day, min, max)} onClick={() => onChange(day)}>{Number(day.slice(-2))}</button>)}
        </div>
    </>;
}
