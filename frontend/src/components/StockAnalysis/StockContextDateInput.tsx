import {CalendarDays} from 'lucide-react';
import CalendarDate from '../common/DateInput/CalendarDate';
import DatePicker from '../common/DateInput/DatePicker';
import './StockContextDateInput.css';

export default function StockContextDateInput({showWeekday, ...props}: {
    label: string; value: string; showWeekday?: boolean; min?: string; max?: string; today?: string; disabled: boolean; onChange: (value: string) => void;
}) {
    return <DatePicker {...props} latest={!props.today} className="stock-context-date-input"
        triggerClassName="stock-context-date-trigger" trigger={<>
            <CalendarDate timestamp={Date.parse(props.value)} showWeekday={!!showWeekday}/>
            {props.today && <CalendarDays size={15}/>}
        </>}/>;
}
