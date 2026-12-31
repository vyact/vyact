import {useCallback, useState, useRef, type DragEvent} from 'react';

export function useCardDrag<T extends {id: string}>(
    items: T[], move: (source: T, targetId: string) => void,
    allowed: (source: T, targetId: string) => boolean = () => true,
) {
    const draggedRef = useRef<string | null>(null);
    const [draggedId, setDraggedId] = useState<string | null>(null);
    const [targetId, setTargetId] = useState<string | null>(null);
    const finish = useCallback(() => {draggedRef.current = null; setDraggedId(null); setTargetId(null);}, []);
    const sourceFor = (id: string) => items.find(item => item.id === draggedRef.current && allowed(item, id));
    return {draggedId, targetId, finish,
        start: (event: DragEvent, id: string) => {
            draggedRef.current = id;
            setDraggedId(id);
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', id);
            const card = event.currentTarget.closest('li');
            if (card) {
                const bounds = card.getBoundingClientRect();
                event.dataTransfer.setDragImage(card, event.clientX - bounds.left, event.clientY - bounds.top);
            }
        },
        over: (event: DragEvent, id: string) => {
            if (!sourceFor(id)) return;
            event.preventDefault(); event.stopPropagation();
            event.dataTransfer.dropEffect = 'move';
            setTargetId(id);
        },
        leave: (event: DragEvent, id: string) => {
            if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
            setTargetId(current => current === id ? null : current);
        },
        drop: (event: DragEvent, id: string) => {
            event.preventDefault(); event.stopPropagation();
            const source = sourceFor(id);
            if (source && source.id !== id) move(source, id);
            finish();
        },
    };
}
