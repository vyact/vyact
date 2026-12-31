import type {MouseEventHandler} from 'react';

export function chartRowClick(open: () => void): MouseEventHandler<HTMLTableRowElement> {
    return ({target, currentTarget}) => {
        if (!(target instanceof Element) || !currentTarget.contains(target)) return;
        if (!target.closest('a, button, input, select, textarea, [role="button"]')) open();
    };
}
