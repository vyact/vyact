import {useLayoutEffect, useRef} from 'react';

/** Only follow explicit additions, leaving edits and reordering at the current position. */
export function useScrollOnAdd() {
    const list = useRef<HTMLOListElement>(null);
    const pending = useRef(false);
    useLayoutEffect(() => {
        if (!pending.current || !list.current) return;
        pending.current = false;
        list.current.scrollTop = list.current.scrollHeight;
    });
    return {list, scrollOnAdd: () => {pending.current = true;}};
}
