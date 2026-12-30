import {stockDateWithWeekday} from './formatStockDate';
import {CalendarDays} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import './StockDateRange.css';

export function StockDate({day, label = day, highlight}: {day: string; label?: string; highlight?: boolean}) {
    return <time dateTime={day} className={highlight ? 'stock-date-deadline' : undefined}>
        {label}
    </time>;
}

export default function StockDateRange({start, end, highlightEnd, showCalendar = true}: {showCalendar?: boolean; start?: string; end?: string; highlightEnd?: boolean}) {
    const {i18n} = useTranslation();
    const dateFormat = stockDateWithWeekday(i18n.resolvedLanguage);
    const date = (day?: string) => day ? <StockDate day={day} label={dateFormat.format(new Date(day))} highlight={highlightEnd && day === end}/> : '–';
    return <span className="stock-date-range">
        {showCalendar && <CalendarDays size={14} aria-hidden="true"/>}
        {date(start)}
        {start !== end && <><span>–</span>{date(end)}</>}
    </span>;
}
