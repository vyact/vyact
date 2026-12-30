import {useEffect, useMemo, useState} from 'react';
import {stockAnalysis, type DailyPrice, type IndexClose} from '../../services/stockAnalysis';
import {aggregatePrices, periodKey, type ChartInterval} from './chartData';
import {advanceDeclineLine, mansfieldRs} from './relativeStrength';
import {refreshChartPage} from './useChartPages';
import {useMarketRefresh} from './useStockPriceRefresh';

type Benchmark = {symbol: string; start: string; rows: IndexClose[]; breadth: boolean};

export default function useRelativeStrength(stockSymbol: string, symbol: string | undefined, rows: DailyPrice[], interval: ChartInterval,
    history: DailyPrice[] | undefined, requestHistory: () => void, period: number, refreshVersion: number, enabled: boolean, showRs: boolean, showAdl: boolean) {
    const [recent, setRecent] = useState<{history: DailyPrice[]; rows: DailyPrice[]}>();
    const [benchmark, setBenchmark] = useState<Benchmark>();
    useEffect(() => {
        if (symbol && showRs) requestHistory();
    }, [symbol, showRs, requestHistory]);
    const daily = useMemo(() => {
        if (!symbol || !showRs || history === rows) return rows;
        const latest = interval === 'day' ? rows : recent && recent.history === history ? recent.rows : undefined;
        if (!latest?.length) return history;
        if (!history) return latest;
        return [...history.filter(row => row.day < latest[0].day), ...latest];
    }, [symbol, interval, rows, history, recent, showRs]);
    // Accumulate from the first available index session regardless of stock listing or chart range.
    const start = daily?.[0]?.day ?? rows[0]?.day;
    useEffect(() => {
        if (!symbol || !start) return;
        const controller = new AbortController();
        void stockAnalysis.indexCloses(symbol, start, controller.signal, showAdl).then(rows => {
            if (!controller.signal.aborted) setBenchmark({symbol, start, rows, breadth: showAdl});
        }).catch(() => { /* Keep the previous reading until the next refresh. */ });
        return () => controller.abort();
    }, [symbol, start, refreshVersion, showAdl]);
    useMarketRefresh(symbol, 60, enabled && !!start, async (code, signal) => {
        if (!start) return;
        // Paged weekly/monthly bars may be dated at the start of the period.
        // Refresh their actual daily closes instead of pairing that label with an index price.
        const previous = benchmark?.symbol === code && benchmark.start === start && benchmark.breadth === showAdl
            ? benchmark.rows : undefined;
        const since = previous && previous.length > 5 ? previous[previous.length - 5].day : undefined;
        const [closes, page] = await Promise.all([
            stockAnalysis.indexCloses(code, since ?? start, signal, showAdl, !!since),
            showRs && history && history !== rows && interval !== 'day'
                ? refreshChartPage(stockSymbol, signal, 'day', daily ?? history) : undefined,
        ]);
        if (signal.aborted) return;
        if (page?.items.length && history) {
            const prior = recent?.history === history ? recent.rows : [];
            setRecent({history, rows: [...prior.filter(row => row.day < page.items[0].day), ...page.items]});
        }
        if (closes.length) {
            const rows = since && previous ? [...previous.filter(row => row.day < closes[0].day), ...closes] : closes;
            setBenchmark({symbol: code, start, rows, breadth: showAdl});
        }
    });
    return useMemo(() => {
        const bars = aggregatePrices(rows, interval);
        if (!symbol || benchmark?.symbol !== symbol) return bars;
        const rs = showRs && daily ? mansfieldRs(daily, benchmark.rows, period, interval) : undefined;
        const adl = showAdl && benchmark.breadth ? advanceDeclineLine(benchmark.rows, interval) : undefined;
        return bars.map(bar => {
            const key = periodKey(bar.day, interval);
            return {...bar, ...rs?.get(key), ...adl?.get(key)};
        });
    }, [symbol, daily, benchmark, period, interval, rows, showRs, showAdl]);
}
