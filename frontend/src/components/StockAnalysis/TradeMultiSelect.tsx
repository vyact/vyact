import {CheckCheck, ListX} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import CustomSelect, {type SelectOption} from '../CustomSelect/CustomSelect';
import {useTradeLabels} from './useTradeLabels';

export default function TradeMultiSelect({label, ids, options, disabled, onChange, placeholder, bulkActions = false}: {
    bulkActions?: boolean; placeholder?: string; label: string; ids: string[]; options: (SelectOption & {shortLabel?: string})[];
    disabled?: boolean; onChange: (ids: string[]) => void;
}) {
    const {t} = useTranslation('common');
    const {tr} = useTradeLabels();
    const selected = options.filter(option => ids.includes(option.value)).map(option => option.shortLabel ?? option.label);
    const enabled = bulkActions ? options.filter(option => !option.disabled).map(option => option.value) : [];
    return <CustomSelect portal searchable ariaLabel={label} value={ids[0] || ''} selectedValues={ids}
        placeholder={placeholder ?? label + ' · ' + tr('ALL')} disabled={disabled} closeOnSelect={false} clearable
        searchAction={bulkActions && <>
            <button type="button" className="custom-select-search-action" aria-label={t('selectAll')}
                disabled={enabled.every(id => ids.includes(id))}
                onClick={event => {event.stopPropagation(); onChange(enabled);}}>
                <CheckCheck size={16} aria-hidden="true"/>
            </button>
            <button type="button" className="custom-select-search-action" aria-label={t('deselectAll')}
                disabled={!ids.length} onClick={event => {event.stopPropagation(); onChange([]);}}>
                <ListX size={16} aria-hidden="true"/>
            </button>
        </>}
        onClear={() => onChange([])} renderTriggerLabel={text => selected.join(', ') || text}
        options={options} onChange={id => onChange(ids.includes(id) ? ids.filter(v => v !== id) : [...ids, id])}/>;
}
