import {useTranslation} from 'react-i18next';
import {calendarDateParts} from './formatCalendarDate';

export default function CalendarDate({timestamp, long, showWeekday = true}: {
    timestamp: number;
    long?: boolean;
    showWeekday?: boolean;
}) {
    const {i18n} = useTranslation('main');
    const {date, weekday, color} = calendarDateParts(timestamp, i18n.language, {long, showWeekday});
    return <>{date}{weekday && <> <span style={{color}}>{weekday}</span></>}</>;
}
