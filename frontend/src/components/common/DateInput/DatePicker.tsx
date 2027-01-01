import {useState, type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import ActionMenu from '../ActionMenu/ActionMenu';
import MonthCalendar from './MonthCalendar';
import {clampDate, localDay} from './calendarDays';

interface DatePickerProps {
    value: string;
    onChange: (day: string) => void;
    label: string;
    trigger: ReactNode;
    className: string;
    triggerClassName: string;
    min?: string;
    max?: string;
    today?: string;
    disabled?: boolean;
    latest?: boolean;
    required?: boolean;
    autoFocus?: boolean;
    invalid?: boolean;
    timeControls?: ReactNode;
}

export default function DatePicker({value, onChange, label, trigger, className, triggerClassName, min, max,
    today = localDay(), disabled, latest, required, autoFocus, invalid, timeControls}: DatePickerProps) {
    const {t} = useTranslation('main');
    const [month, setMonth] = useState('');
    const toggle = (open: boolean) => setMonth(open ? clampDate(value || today, min, max).slice(0, 7) : '');
    const choose = (day: string) => {
        onChange(day);
        setMonth(timeControls ? day.slice(0, 7) : '');
    };
    return <ActionMenu isOpen={!!month && !disabled} onOpenChange={toggle} disabled={disabled}
        preferredSide={latest ? 'top' : 'bottom'} align={latest ? 'end' : 'start'}
        className={className} triggerClassName={triggerClassName} menuClassName="date-calendar"
        ariaLabel={label} trigger={trigger} autoFocus={autoFocus} invalid={invalid}
        initialFocusSelector='[aria-pressed="true"]:enabled, [aria-current="date"]:enabled'>
        {month && <MonthCalendar month={month} value={value} min={min} max={max}
            onMonthChange={setMonth} onChange={choose}/>}
        {latest ? <button type="button" className="date-calendar-latest" disabled={!max} onClick={() => max && choose(max)}>
            {t('stockAnalysis.discussion.latestDate')}
        </button> : <div className="date-calendar-actions">
            {!required && <button type="button" disabled={!value} onClick={() => choose('')}>{t('common:delete')}</button>}
            <button type="button" disabled={today !== clampDate(today, min, max)}
                onClick={() => choose(today)}>{t('googleWorkspace.calendar.today')}</button>
            {timeControls}
        </div>}
    </ActionMenu>;
}
