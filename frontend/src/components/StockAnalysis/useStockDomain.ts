import {useEffect, useState} from 'react';
import useVyvowTokenStatus from '../../hooks/useVyvowTokenStatus';
import {STOCK_DOMAIN_CHANGED, vyvowStock} from '../../services/vyvowStock';

export default function useStockDomain() {
    const enabled = useVyvowTokenStatus();
    const [origin, setOrigin] = useState('');
    const [saved, setSaved] = useState('');
    const [pending, setPending] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!enabled) return;
        const load = new AbortController();
        vyvowStock.settings(load.signal).then(connection => {
            if (load.signal.aborted) return;
            const value = connection.confirmed ? connection.origin : '';
            setOrigin(value);
            setSaved(value);
        }).catch(() => { if (!load.signal.aborted) setError('failed'); })
            .finally(() => { if (!load.signal.aborted) setPending(false); });
        return () => load.abort();
    }, [enabled]);
    const dirty = enabled && origin.trim() !== saved;
    const save = async () => {
        if (!dirty) return true;
        try {
            const connection = await vyvowStock.save(origin.trim(), new AbortController().signal);
            setOrigin(connection.origin);
            setSaved(connection.origin);
            window.dispatchEvent(new Event(STOCK_DOMAIN_CHANGED));
            return true;
        } catch (reason) {
            setError(reason instanceof Error && reason.message === '422' ? 'invalid' : 'failed');
            return false;
        }
    };
    return {enabled, origin, saved, dirty, pending, error, save, change: (value: string) => {
        setOrigin(value);
        setError('');
    }};
}
