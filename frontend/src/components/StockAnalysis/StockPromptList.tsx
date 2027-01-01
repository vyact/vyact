import {GripVertical, Pencil, Trash2} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {useStockListDrag} from './useStockListDrag';
import ToggleSwitch from '../common/ToggleSwitch/ToggleSwitch';
import {reorderItems} from './groupOrdering';

export type StockPrompt = {id: string; title: string; text: string; enabled: boolean; enabledByMenu?: Record<string, boolean>};

export default function StockPromptList({isEnabled, toggle, items, disabled, onChange, onEdit, onDelete}: {
    isEnabled: (item: StockPrompt) => boolean; toggle: (index: number) => void;
    onEdit: (item: StockPrompt) => void; onDelete: (item: StockPrompt) => void;
    items: StockPrompt[]; disabled: boolean; onChange: (next: StockPrompt[]) => void;
}) {
    const {t} = useTranslation(['settings', 'main']);
    const move = (source: StockPrompt, target?: StockPrompt) => {
        if (target && !disabled) onChange(reorderItems(items, source, target));
    };
    const rowProps = useStockListDrag(items, disabled, onChange);
    return <ol className="stock-prompt-list">
            {items.map((item, index) => {
                const title = item.title || `${t('main:stockAnalysis.discussion.commonPrompt')} ${index + 1}`;
                return <li key={item.id} {...rowProps(item)}>
                    <button type="button" className="stock-discussion-header-action stock-prompt-grip"
                        disabled={disabled} aria-label={t('promptProcessing.drag', {title})}
                        onKeyDown={event => {
                            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                            event.preventDefault();
                            move(item, items[index + (event.key === 'ArrowUp' ? -1 : 1)]);
                        }}><GripVertical size={16}/></button>
                    <div className="stock-prompt-summary">
                        <strong>{index + 1}. {title}</strong>
                        <span>{item.text}</span>
                    </div>
                    <div className="stock-prompt-actions">
                        <ToggleSwitch checked={isEnabled(item)} disabled={disabled} label={t('promptProcessing.include', {title})}
                            onChange={() => toggle(index)}/>
                        <button type="button" className="stock-discussion-header-action stock-prompt-edit" disabled={disabled}
                            aria-label={t('common:edit') + ' ' + title}
                            onClick={() => onEdit(item)}><Pencil size={16}/></button>
                        <button type="button" className="stock-discussion-header-action stock-prompt-delete" disabled={disabled}
                            aria-label={t('promptProcessing.deleteCustom') + ' ' + title}
                            onClick={() => onDelete(item)}><Trash2 size={16}/></button>
                    </div>
                </li>;
            })}
        </ol>;
}
