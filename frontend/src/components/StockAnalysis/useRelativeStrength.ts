import {useEffect, useMemo, useState} from 'react';
import {stockAnalysis, type DailyPrice} from '../../services/stockAnalysis';
import {aggregatePrices, periodKey, type ChartInterval} from './chartData';
import {mansfieldRs} from './relativeStrength';
import {useMarketRefresh} from './useStockPriceRefresh';

type Benchmark = {symbol: string; rows: Pick<DailyPrice, 'day' | 'close'>[]};

export default function useRelativeStrength(stockSymbol: string, symbol: string | undefined, rows: DailyPrice[], interval: ChartInterval,
    history: DailyPrice[] | undefined, requestHistory: () => void, period: number, refreshVersion: number, enabled: boolean) {
    const [recent, setRecent] = useState<{history: DailyPrice[]; rows: DailyPrice[]}>();
    const [benchmark, setBenchmark] = useState<Benchmark>();
    useEffect(() => {
        if (symbol) requestHistory();
    }, [symbol, requestHistory]);
    const daily = useMemo(() => {
        if (!symbol || history === rows) return rows;
        const latest = interval === 'day' ? rows : recent && recent.history === history ? recent.rows : undefined;
        if (!latest?.length) return history;
        if (!history) return latest;
        return [...history.filter(row => row.day < latest[0].day), ...latest];
    }, [symbol, interval, rows, history, recent]);
    const start = daily?.[0]?.day;
    useEffect(() => {
        if (!symbol || !start) return;
        const controller = new AbortController();
        void stockAnalysis.indexCloses(symbol, start, controller.signal).then(rows => {
            if (!controller.signal.aborted) setBenchmark({symbol, rows});
        }).catch(() => { /* Keep the previous reading until the next refresh. */ });
        return () => controller.abort();
    }, [symbol, start, refreshVersion]);
    useMarketRefresh(symbol, 60, enabled && !!start, async (code, signal) => {
        if (!start) return;
        // Paged weekly/monthly bars may be dated at the start of the period.
        // Refresh their actual daily closes instead of pairing that label with an index price.
        const [closes, page] = await Promise.all([
            stockAnalysis.indexCloses(code, start, signal),
            history && history !== rows && interval !== 'day' ? stockAnalysis.chart(stockSymbol, signal, '1d') : undefined,
        ]);
        if (signal.aborted) return;
        if (page?.items.length && history) setRecent({history, rows: page.items});
        setBenchmark({symbol: code, rows: closes});
    });
    return useMemo(() => {
        const bars = aggregatePrices(rows, interval);
        if (!symbol || !daily || benchmark?.symbol !== symbol) return bars;
        const values = mansfieldRs(daily, benchmark.rows, period, interval);
        return bars.map(bar => ({...bar, ...values.get(periodKey(bar.day, interval))}));
    }, [symbol, daily, benchmark, period, interval, rows]);
}
