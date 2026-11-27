import {useEffect, useState} from 'react';
import {stockAnalysis, type MarketIndex} from '../../services/stockAnalysis';

const REFRESH_MS = 60_000;

export default function useGlobalMarketIndicators() {
    const [quotes, setQuotes] = useState<MarketIndex[]>([]);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        let pending = false;
        let refreshAt = 0;
        let timer: number | undefined;
        const refresh = async () => {
            if (pending || document.hidden || Date.now() < refreshAt) return;
            pending = true;
            try {
                const next = await stockAnalysis.globalIndicators(controller.signal);
                if (!controller.signal.aborted) {
                    setQuotes(next); setFailed(next.some(quote => quote.stale));
                    const deadlines = next.map(quote => quote.nextRefreshAt).filter((value): value is number => value != null && Number.isFinite(value));
                    refreshAt = deadlines.length ? Math.min(...deadlines) * 1000 : Date.now() + REFRESH_MS;
                }
            } catch {if (!controller.signal.aborted) {setFailed(true); refreshAt = Date.now() + REFRESH_MS;}}
            finally {
                pending = false;
                if (!controller.signal.aborted) {
                    window.clearTimeout(timer);
                    timer = window.setTimeout(() => void refresh(), Math.max(1000, Math.min(86_400_000, refreshAt - Date.now())));
                }
            }
        };
        void refresh();

        document.addEventListener('visibilitychange', refresh);
        return () => {controller.abort(); window.clearTimeout(timer); document.removeEventListener('visibilitychange', refresh);};
    }, []);
    return {quotes, failed};
}
