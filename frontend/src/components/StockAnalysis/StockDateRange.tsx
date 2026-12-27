import {CalendarDays} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import './StockDateRange.css';

export default function StockDateRange({start, end}: {start?: string; end?: string}) {
    const {i18n} = useTranslation();
    const dateFormat = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
        year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', timeZone: 'UTC',
    });
    const date = (day?: string) => day ? <time dateTime={day}>{dateFormat.format(new Date(day))}</time> : '–';
    return <div className="stock-date-range">
        <CalendarDays size={14} aria-hidden="true"/>
        {date(start)}
        {start !== end && <><span>–</span>{date(end)}</>}
    </div>;
}
