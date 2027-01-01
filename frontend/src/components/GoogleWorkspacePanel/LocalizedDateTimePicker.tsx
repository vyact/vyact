import {CalendarDays} from 'lucide-react';
import DatePicker from '../common/DateInput/DatePicker';
import {localDay} from '../common/DateInput/calendarDays';
import CustomSelect from '../CustomSelect/CustomSelect';
import type {SelectOption} from '../CustomSelect/CustomSelect';

type LocalizedDateTimePickerProps = {
    value: string;
    language: string;
    label: string;
    invalid?: boolean;
    onChange: (value: string) => void;
};

const pad2 = (value: number) => String(value).padStart(2, '0');
const MINUTE_OPTION_INTERVAL = 5;
const HOUR_OPTIONS: SelectOption[] = Array.from({length: 24}, (_, hour) => ({
    value: String(hour),
    label: pad2(hour),
}));
const MINUTE_OPTIONS: SelectOption[] = Array.from({length: 60 / MINUTE_OPTION_INTERVAL}, (_, index) => {
    const minute = index * MINUTE_OPTION_INTERVAL;
    return {
        value: String(minute),
        label: pad2(minute),
    };
});

const parseValue = (value: string) => {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
    if (!match) return null;
    return new Date(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]),
        Number(match[4]),
        Number(match[5]),
    );
};

const serializeValue = (value: Date) =>
    `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}T${pad2(value.getHours())}:${pad2(value.getMinutes())}`;

export default function LocalizedDateTimePicker({value, language, label, invalid, onChange}: LocalizedDateTimePickerProps) {
    const selected = parseValue(value);
    const formattedValue = selected
        ? new Intl.DateTimeFormat(language, {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        }).format(selected)
        : '';

    const updateTime = (part: 'hour' | 'minute', nextPart: number) => {
        const nextValue = selected ? new Date(selected) : new Date();
        if (part === 'hour') nextValue.setHours(nextPart);
        else nextValue.setMinutes(nextPart);
        nextValue.setSeconds(0, 0);
        onChange(serializeValue(nextValue));
    };

    return <DatePicker label={label} value={selected ? localDay(selected) : ''} invalid={invalid}
        className={`gwp-date-time-picker${invalid ? ' invalid' : ''}`} triggerClassName="gwp-date-time-trigger"
        trigger={<><span>{formattedValue}</span><CalendarDays aria-hidden="true" size={17}/></>}
        required onChange={day => onChange(day + 'T' + (selected ? value.slice(11) : '09:00'))}
        timeControls={
            <div className="gwp-date-time-selects">
                <CustomSelect
                    className="gwp-date-time-select"
                    ariaLabel="Hour"
                    options={HOUR_OPTIONS}
                    value={String(selected?.getHours() ?? 9)}
                    onChange={hour => updateTime('hour', Number(hour))}
                />
                <span>:</span>
                <CustomSelect
                    className="gwp-date-time-select"
                    ariaLabel="Minute"
                    options={MINUTE_OPTIONS}
                    value={String(selected?.getMinutes() ?? 0)}
                    onChange={minute => updateTime('minute', Number(minute))}
                />
            </div>
        }/>;
}
