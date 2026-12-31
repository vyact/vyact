import {useEffect, type DragEvent} from 'react';
import {useCardDrag} from '../../hooks/useCardDrag';
import {reorderItems} from './groupOrdering';

export function useStockListDrag<T extends {id: string}>(items: T[], disabled: boolean, onChange: (items: T[]) => void) {
    const drag = useCardDrag(items, (source, id) => {
        const target = items.find(row => row.id === id);
        if (target) onChange(reorderItems(items, source, target));
    }, (source, id) => !disabled && source.id !== id);

    useEffect(() => {
        if (!drag.draggedId) return;
        const finish = drag.finish;
        window.addEventListener('dragend', finish);
        window.addEventListener('drop', finish);
        window.addEventListener('blur', finish);
        return () => {
            window.removeEventListener('dragend', finish);
            window.removeEventListener('drop', finish);
            window.removeEventListener('blur', finish);
        };
    }, [drag.draggedId, drag.finish]);

    return ({id}: T) => ({
        draggable: !disabled,
        className: drag.draggedId === id ? 'is-dragging' : drag.targetId === id ? 'is-drop-target' : '',
        onDragStart(event: DragEvent) {
            if (disabled || (event.target as Element).closest('.stock-prompt-actions')) {
                event.preventDefault();
                return;
            }
            drag.start(event, id);
        },
        onDragOver: (event: DragEvent) => drag.over(event, id),
        onDragLeave: (event: DragEvent) => drag.leave(event, id),
        onDrop: (event: DragEvent) => drag.drop(event, id),
        onDragEnd: drag.finish,
    });
}
