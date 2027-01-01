import {useLayoutEffect, useRef} from 'react';

const timing = {duration: 240, easing: 'cubic-bezier(.22,.75,.25,1)'};

// Keep the last painted widths so changing the split never expands the composer first.
export function useChatSplitMotion(activePanel: string | null) {
    const ref = useRef<HTMLDivElement>(null);
    const widths = useRef(new Map<Element, number>());

    useLayoutEffect(() => {
        const column = ref.current;
        if (!column) return;
        const elements = [column, ...column.querySelectorAll('.chat-area-content, .chat-input-wrap, .followup-bar')];
        const previous = widths.current;
        const next = new Map(elements.map(el => [el, el.getBoundingClientRect().width]));
        widths.current = next;
        const animations: Animation[] = [];
        if (previous.has(column) && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            for (const [el, width] of next) {
                const from = previous.get(el);
                // Equal endpoints still need a fixed pixel width while the parent changes.
                // Otherwise 52% and 100% resolve against the moving column on every frame.
                if (!from || !width) continue;
                const frame = (size: number) => el === column
                    ? {flex: `0 0 ${size}px`}
                    : {width: `${size}px`, minWidth: '0px'};
                animations.push(el.animate([frame(from), frame(width)], timing));
            }
        }
        const observer = new ResizeObserver(entries => {
            for (const entry of entries) next.set(entry.target, entry.borderBoxSize[0].inlineSize);
        });
        elements.forEach(el => observer.observe(el, {box: 'border-box'}));
        const cancel = () => animations.forEach(animation => animation.cancel());
        const resizer = column.parentElement?.querySelector('.panel-resizer');
        resizer?.addEventListener('pointerdown', cancel);
        return () => {
            observer.disconnect();
            resizer?.removeEventListener('pointerdown', cancel);
            cancel();
        };
    }, [activePanel]);

    return ref;
}
