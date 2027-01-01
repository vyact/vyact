import {useEffect, useState, type DragEvent} from 'react';

export function isChatDropTarget(target: EventTarget | null) {
    return target instanceof Element && !target.closest('.workspace-layout, .google-workspace-panel, .memo-editor-content');
}

export function useChatFileDrag(enabled: boolean) {
    const [dragging, setDragging] = useState(false);

    useEffect(() => {
        // Nested editors can consume the drop before it bubbles to the chat.
        const reset = () => setDragging(false);
        window.addEventListener('drop', reset, true);
        window.addEventListener('dragend', reset, true);
        window.addEventListener('blur', reset);
        return () => {
            window.removeEventListener('drop', reset, true);
            window.removeEventListener('dragend', reset, true);
            window.removeEventListener('blur', reset);
        };
    }, []);

    return {
        dragging: enabled && dragging,
        onDragEnterCapture(event: DragEvent) {
            setDragging(enabled && event.dataTransfer.types.includes('Files') && isChatDropTarget(event.target));
        },
        onDragLeave(event: DragEvent) {
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)
                || !isChatDropTarget(event.relatedTarget)) setDragging(false);
        },
    };
}
