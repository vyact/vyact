import {GripVertical, Pencil, Trash2} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {useCardDrag} from '../../hooks/useCardDrag';
import ToggleSwitch from '../common/ToggleSwitch/ToggleSwitch';
import {reorderItems} from './groupOrdering';

export type StockPrompt = {id: string; title: string; text: string; enabled: boolean};

export default function StockPromptList({items, disabled, onChange, onEdit, onDelete}: {
    onEdit: (item: StockPrompt) => void; onDelete: (item: StockPrompt) => void;
    items: StockPrompt[]; disabled: boolean; onChange: (next: StockPrompt[]) => void;
}) {
    const {t} = useTranslation(['settings', 'main']);
    const move = (source: StockPrompt, target?: StockPrompt) => {
        if (target && !disabled) onChange(reorderItems(items, source, target));
    };
    const drag = useCardDrag(items, (source, id) => move(source, items.find(item => item.id === id)));
    return <ol className="stock-prompt-list">
            {items.map((item, index) => {
                const title = item.title || `${t('main:stockAnalysis.discussion.commonPrompt')} ${index + 1}`;
                const target = drag.targetId === item.id && drag.draggedId !== item.id;
                return <li key={item.id} data-dragging={drag.draggedId === item.id}
                    data-drop={target}
                    onDragOver={event => drag.over(event, item.id)} onDrop={event => drag.drop(event, item.id)}>
                    <button type="button" className="stock-discussion-header-action stock-prompt-grip"
                        disabled={disabled} draggable={!disabled} aria-label={t('promptProcessing.drag', {title})}
                        onDragStart={event => drag.start(event, item.id)} onDragEnd={drag.finish}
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
                        <ToggleSwitch checked={item.enabled} disabled={disabled} label={t('promptProcessing.include', {title})}
                            onChange={enabled => onChange(items.map(row => row === item ? {...row, enabled} : row))}/>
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
