import CustomSelect, {type SelectOption} from '../CustomSelect/CustomSelect';
import {useTradeLabels} from './useTradeLabels';

export default function TradeMultiSelect({label, ids, options, disabled, onChange, placeholder}: {
    placeholder?: string; label: string; ids: string[]; options: (SelectOption & {shortLabel?: string})[];
    disabled?: boolean; onChange: (ids: string[]) => void;
}) {
    const {tr} = useTradeLabels();
    const selected = options.filter(option => ids.includes(option.value)).map(option => option.shortLabel ?? option.label);
    return <CustomSelect portal searchable ariaLabel={label} value={ids[0] || ''} selectedValues={ids}
        placeholder={placeholder ?? label + ' · ' + tr('ALL')} disabled={disabled} closeOnSelect={false} clearable
        onClear={() => onChange([])} renderTriggerLabel={text => selected.join(', ') || text}
        options={options} onChange={id => onChange(ids.includes(id) ? ids.filter(v => v !== id) : [...ids, id])}/>;
}
