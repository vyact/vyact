import {isSectorIndex} from '../../utils/stockSymbols';
import {useEffect, useRef} from 'react';
import {stockAnalysis, type DailyPrice} from '../../services/stockAnalysis';

export async function refreshDailyPrices(symbol: string, signal: AbortSignal, current?: DailyPrice[]) {
    if (!current?.length) return stockAnalysis.prices(symbol, signal);
    const {items: latest, partial} = await stockAnalysis.priceUpdate(symbol, signal);
    if (!partial) return latest;
    if (signal.aborted) return current;
    const last = current[current.length - 1];
    const overlap = latest.find(row => row.day === last.day);
    // A missing session or a split can invalidate the old portion of the series.
    if (!overlap || (latest[latest.length - 1].day > last.day && overlap.close !== last.close)) {
        return stockAnalysis.prices(symbol, signal);
    }
    return [...current.filter(row => row.day < latest[0].day), ...latest];
}

export default function useStockPriceRefresh(symbol: string | undefined, seconds: number, enabled: boolean,
    onRows: (rows: DailyPrice[]) => void, manualRefreshVersion = 0, current?: DailyPrice[]) {
    const receive = useRef(onRows);
    useEffect(() => {receive.current = onRows;}, [onRows]);
    const lastManualRefresh = useRef(manualRefreshVersion);
    useEffect(() => {
        if (lastManualRefresh.current === manualRefreshVersion) return;
        lastManualRefresh.current = manualRefreshVersion;
        if (!symbol) return;
        const controller = new AbortController();
        void stockAnalysis.prices(symbol, controller.signal).then(rows => {
            if (!controller.signal.aborted && rows.length) receive.current(rows);
        }).catch(() => { /* Preserve the comparison if the manual request fails. */ });
        return () => controller.abort();
    }, [symbol, manualRefreshVersion]);
    useMarketRefresh(symbol, seconds, enabled, async (code, signal) => {
        const rows = await refreshDailyPrices(code, signal, current);
        if (!signal.aborted && rows.length) receive.current(rows);
    });
}

export function useMarketRefresh(symbol: string | undefined, seconds: number, enabled: boolean,
    onTick: (symbol: string, signal: AbortSignal) => Promise<void>) {
    const tick = useRef(onTick);
    useEffect(() => {tick.current = onTick;}, [onTick]);
    useEffect(() => {
        if (!symbol || !enabled || isSectorIndex(symbol)) return;
        const controller = new AbortController();
        let pending = false;
        let wasOpen = false;
        const refresh = async (initial = false) => {
            if (pending || document.visibilityState === 'hidden') return;
            pending = true;
            try {
                const status = await stockAnalysis.tradingStatus(symbol, controller.signal);
                const shouldFetch = !initial && (status.open || wasOpen);
                wasOpen = status.open;
                if (shouldFetch && !controller.signal.aborted) await tick.current(symbol, controller.signal);
            } catch {
                // Preserve the displayed chart and retry on the next interval.
            } finally {pending = false;}
        };
        void refresh(true);
        const timer = window.setInterval(() => {void refresh();}, seconds * 1000);
        return () => {controller.abort(); window.clearInterval(timer);};
    }, [symbol, seconds, enabled]);
}
