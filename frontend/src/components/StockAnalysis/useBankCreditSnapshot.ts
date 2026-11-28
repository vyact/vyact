import {useEffect, useState} from 'react';
import {stockAnalysis, type BankCreditSnapshot} from '../../services/stockAnalysis';

const REFRESH_MS = 15 * 60 * 1000;

export default function useBankCreditSnapshot(hidden: boolean) {
    const [snapshot, setSnapshot] = useState<BankCreditSnapshot>();
    useEffect(() => {
        if (hidden) return;
        const controller = new AbortController();
        let nextRefresh = 0;
        let pending = false;
        let timer: number | undefined;
        const refresh = async () => {
            if (document.hidden || pending || Date.now() < nextRefresh) return;
            pending = true;
            try {
                const result = await stockAnalysis.bankCredit(controller.signal);
                if (!controller.signal.aborted) setSnapshot(result);
            } catch {
                if (!controller.signal.aborted) setSnapshot(previous => ({data: previous?.data ?? null, stale: true}));
            } finally {
                pending = false;
                nextRefresh = Date.now() + REFRESH_MS;
                if (!controller.signal.aborted) {
                    window.clearTimeout(timer);
                    timer = window.setTimeout(() => void refresh(), REFRESH_MS);
                }
            }
        };
        void refresh();
        document.addEventListener('visibilitychange', refresh);
        return () => {
            controller.abort();
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', refresh);
        };
    }, [hidden]);

    return snapshot;
}
