import {useCallback, useEffect, useRef, useState, type SetStateAction} from 'react';
import {assertOk} from '../../utils/apiError';

export default function useCachedStockPreferences<T extends unknown[] | Record<string, unknown>>(endpoint: string, storageKey: string, normalize: (value: unknown) => T) {
    const [items, updateItems] = useState<T>(() => {
        try {return normalize(JSON.parse(localStorage.getItem(storageKey) ?? '[]'));} catch {return normalize([]);}
    });
    const [loaded, setLoaded] = useState(false);
    const [failed, setFailed] = useState(false);
    const [loadAttempt, setLoadAttempt] = useState(0);
    const loadedRef = useRef(false);
    const current = useRef(items);
    const pendingEdits = useRef<SetStateAction<T>[]>([]);
    const saved = useRef<string | undefined>(undefined);
    const pendingWrites = useRef(0);
    const writes = useRef(Promise.resolve());
    const save = useCallback((next: T) => {
        const signature = JSON.stringify(next);
        if (saved.current === signature && pendingWrites.current === 0) {
            setFailed(false);
            return Promise.resolve(true);
        }
        pendingWrites.current += 1;
        const result = writes.current.then(async () => {
            try {
                const response = await fetch(`/api/stock-analysis/${endpoint}`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({items: next})});
                await assertOk(response);
                saved.current = signature;
                if (JSON.stringify(current.current) === signature) setFailed(false);
                return true;
            } catch {
                if (JSON.stringify(current.current) === signature) setFailed(true);
                return false;
            } finally {pendingWrites.current -= 1;}
        });
        writes.current = result.then(() => {});
        return result;
    }, [endpoint]);
    const setItems = (change: SetStateAction<T>) => {
        if (!loadedRef.current) pendingEdits.current.push(change);
        const next = normalize(typeof change === 'function' ? change(current.current) : change);
        current.current = next;
        updateItems(next);
        return loadedRef.current ? save(next) : undefined;
    };
    useEffect(() => {
        const controller = new AbortController();
        setFailed(false);
        fetch(`/api/stock-analysis/${endpoint}`, {signal: controller.signal, cache: 'no-store'})
            .then(async response => {await assertOk(response); return response.json() as Promise<{items: unknown}>;}).then(result => {
            if (controller.signal.aborted) return;
            const remote = result.items === null ? null : normalize(result.items);
            let next = remote ?? current.current;
            saved.current = remote === null ? undefined : JSON.stringify(remote);
            // Apply edits made while loading to the server snapshot, preserving remote order.
            if (remote !== null) {
                for (const change of pendingEdits.current) next = typeof change === 'function' ? change(next) : change;
            }
            pendingEdits.current = [];
            next = normalize(next);
            loadedRef.current = true;
            current.current = next;
            updateItems(next);
            setLoaded(true);
            void save(next);
        }).catch(() => {if (!controller.signal.aborted) setFailed(true);});
        return () => controller.abort();
    }, [loadAttempt, endpoint, normalize, save]);
    useEffect(() => {
        try {localStorage.setItem(storageKey, JSON.stringify(items));} catch { /* Cache is optional. */ }
    }, [items, storageKey]);
    return {items, setItems, loaded, failed, retry: () => {
        setFailed(false);
        if (loadedRef.current) void save(current.current);
        else setLoadAttempt(value => value + 1);
    }};
}
