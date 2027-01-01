import {useCallback, useEffect, useRef, useState} from 'react';
import {assertOk} from '../../utils/apiError';
import type {StockPrompt} from './StockPromptList';

const endpoint = '/api/stock-analysis/common-prompt';

export default function useStockPrompts(visible: boolean, menu: string) {
    const [items, setItems] = useState<StockPrompt[] | null>(null);
    const [panel, setPanel] = useState<'quick' | 'settings' | null>(null);
    const [pending, setPending] = useState(false);
    const [failed, setFailed] = useState(false);
    const confirmed = useRef<StockPrompt[] | null>(null);
    const latest = useRef<StockPrompt[] | null>(null);
    const outstanding = useRef(0);
    const writes = useRef(Promise.resolve());
    const revision = useRef(0);

    const load = useCallback(async () => {
        const request = ++revision.current;
        setFailed(false);
        try {
            await writes.current;
            const response = await assertOk(await fetch(endpoint, {cache: 'no-store'}));
            const data = await response.json();
            if (!Array.isArray(data.items)) throw new Error('Invalid stock prompts');
            if (request !== revision.current) return;
            confirmed.current = latest.current = data.items;
            setItems(data.items);
        } catch {
            if (request === revision.current) setFailed(true);
        }
    }, []);

    useEffect(() => {
        if (visible) void load();
        else setPanel(null);
    }, [visible, load]);

    // Serialize saves so a slow earlier response cannot undo later toggles.
    const save = useCallback((next: StockPrompt[]) => {
        ++revision.current;
        latest.current = next;
        setItems(next);
        outstanding.current++;
        setPending(true);
        setFailed(false);
        const result = writes.current.then(async () => {
            try {
                await assertOk(await fetch(endpoint, {
                    method: 'PUT', headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({items: next}),
                }));
                confirmed.current = next;
                return true;
            } catch {
                if (latest.current === next) {
                    latest.current = confirmed.current;
                    setItems(confirmed.current);
                    setFailed(true);
                }
                return false;
            } finally {
                if (--outstanding.current === 0) setPending(false);
            }
        });
        writes.current = result.then(() => {});
        return result;
    }, []);

    const isEnabled = useCallback((item: StockPrompt) => item.enabledByMenu?.[menu] ?? item.enabled, [menu]);

    const toggle = useCallback((index: number) => {
        const rows = latest.current;
        if (rows?.[index]) void save(rows.map((row, i) => i === index ? {
            ...row, enabledByMenu: {...row.enabledByMenu, [menu]: !isEnabled(row)},
        } : row));
    }, [save, menu, isEnabled]);

    return {menu, isEnabled, items, panel, setPanel, pending, failed, setFailed, load, save, toggle};
}

export type StockPrompts = ReturnType<typeof useStockPrompts>;
