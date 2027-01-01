import {useRef, useState} from 'react';
import {CalendarDays} from 'lucide-react';
import CalendarDate from './CalendarDate';
import DatePicker from './DatePicker';
import './DateInput.css';

interface DateInputProps {
    label: string;
    name?: string;
    value?: string;
    defaultValue?: string;
    min?: string;
    max?: string;
    disabled?: boolean;
    showIcon?: boolean;
    showWeekday?: boolean;
    required?: boolean;
    autoFocus?: boolean;
    onChange?: (value: string) => void;
}

export default function DateInput({name, value, defaultValue = '', showIcon = true, showWeekday = false, onChange, ...props}: DateInputProps) {
    const [internal, setInternal] = useState(defaultValue);
    const day = value ?? internal;
    const field = useRef<HTMLInputElement>(null);
    const choose = (next: string) => {
        // Keep native min/max validation, FormData and parent form change handlers.
        if (!field.current) return;
        field.current.valueAsNumber = Date.parse(next);
        field.current.dispatchEvent(new Event('input', {bubbles: true}));
    };
    return <div className="date-input-field">
        <DatePicker {...props} value={day} onChange={choose} className="date-input-anchor" triggerClassName="date-input"
            trigger={<>
                <span><CalendarDate timestamp={Date.parse(day)} showWeekday={showWeekday}/></span>
                {showIcon && <CalendarDays size={17} aria-hidden="true"/>}
            </>}/>
        <input ref={field} className="date-input-value" type="date" name={name} value={day} tabIndex={-1}
            aria-hidden="true" disabled={props.disabled} required={props.required} min={props.min} max={props.max}
            onChange={event => {
                const next = event.target.value;
                if (value === undefined) setInternal(next);
                onChange?.(next);
            }}/>
    </div>;
}
