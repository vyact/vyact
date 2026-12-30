import {useCallback, useEffect, useRef, useState} from 'react';
import {stockAnalysis, type ChartPage, type DailyPrice} from '../../services/stockAnalysis';
import {readChartPeriod, type ChartPeriod} from './chartPeriodPreference';
import {periodKey, type ChartInterval} from './chartData';
import {refreshDailyPrices, useMarketRefresh} from './useStockPriceRefresh';

const API_INTERVALS = {day: '1d', week: '1wk', month: '1mo', year: '1y'};
// Include a scroll buffer and allow for instruments trading every calendar day.
export function chartPageSize(interval: ChartInterval, months: ChartPeriod) {
    if (interval !== 'day') return 500;
    return months ? Math.max(500, months / 12 * 366 + 100) : 2000;
}

type ChartState = ChartPage & {symbol: string; interval: ChartInterval};

export function mergeLatest(current: ChartPage, page: ChartPage, interval: ChartInterval = 'day'): ChartPage {
    if (!current.paged || !page.paged || !page.hasMore || !page.items.length) return page;
    const firstPeriod = periodKey(page.items[0].day, interval);
    const last = current.items[current.items.length - 1];
    if (!last || firstPeriod > periodKey(last.day, interval)) return page;
    const older = current.items.filter(row => periodKey(row.day, interval) < firstPeriod);
    return older.length ? {items: [...older, ...page.items], paged: true, hasMore: current.hasMore} : page;
}

// Dated trades can predate the first chart page. Keep all daily bars for marker placement.
export async function loadChartSeries(symbol: string, signal: AbortSignal, interval: ChartInterval,
    fullHistory: boolean, limit?: number): Promise<ChartPage> {
    if (fullHistory) return {items: await stockAnalysis.prices(symbol, signal), paged: false, hasMore: false};
    return stockAnalysis.chart(symbol, signal, API_INTERVALS[interval], undefined, limit);
}

export async function refreshChartPage(symbol: string, signal: AbortSignal, interval: ChartInterval, current: DailyPrice[]) {
    const page = await stockAnalysis.chart(symbol, signal, API_INTERVALS[interval], undefined, undefined, true);
    if (signal.aborted || !page.paged || !page.hasMore) return page;
    const last = current[current.length - 1];
    const lastPeriod = last && periodKey(last.day, interval);
    if (lastPeriod && page.items.some(row => periodKey(row.day, interval) === lastPeriod)) return page;
    // A tab may have slept longer than the entire refresh window.
    return loadChartSeries(symbol, signal, interval, false, chartPageSize(interval, readChartPeriod()));
}

export default function useChartPages(symbol: string | undefined, visible: boolean, seconds: number, refreshVersion: number,
    historyVisible: boolean, fullHistory = false) {
    const [activeSymbol, setActiveSymbol] = useState(symbol);
    const [current, setData] = useState<ChartState>();
    const [interval, changeInterval] = useState<ChartInterval>('day');
    const [completed, setCompleted] = useState<{interval: ChartInterval; version: number}>();
    const [priceError, setPriceError] = useState(false);
    const [contextRequested, setContextRequested] = useState(false);
    const [history, setHistory] = useState<DailyPrice[]>();
    const [historyError, setHistoryError] = useState(false);
    if (activeSymbol !== symbol) {
        setActiveSymbol(symbol);
        setData(undefined);
        changeInterval('day');
        setCompleted(undefined);
        setPriceError(false);
        setContextRequested(false);
        setHistory(undefined);
        setHistoryError(false);
    }
    const olderRequest = useRef<AbortController | null>(null);
    const paged = current?.paged;
    const queryInterval = paged === false ? 'day' : interval;
    const loading = !!symbol && (completed?.interval !== queryInterval || completed.version !== refreshVersion);
    useMarketRefresh(symbol, seconds, visible && !loading && !!current, async (code, signal) => {
        if (!current) return;
        const page = current.paged
            ? await refreshChartPage(code, signal, queryInterval, current.items)
            : {...current, items: await refreshDailyPrices(code, signal, current.items)};
        if (signal.aborted || !page.items.length) return;
        setData(previous => previous?.symbol === code && previous.interval === queryInterval
            ? {...previous, ...mergeLatest(previous, page, queryInterval)} : previous);
    });

    useEffect(() => {
        if (!symbol) return;
        const controller = new AbortController();
        void loadChartSeries(symbol, controller.signal, queryInterval, fullHistory, chartPageSize(queryInterval, readChartPeriod())).then(page => {
            if (controller.signal.aborted) return;
            if (!page.items.length) {
                setPriceError(true);
                return;
            }
            setPriceError(false);
            setData(previous => {
                const result = previous?.symbol === symbol && previous.interval === queryInterval
                    ? mergeLatest(previous, page, queryInterval) : page;
                return {...result, symbol, interval: queryInterval};
            });
        }).catch(() => {
            if (!controller.signal.aborted) setPriceError(true);
        }).finally(() => {
            if (!controller.signal.aborted) setCompleted({interval: queryInterval, version: refreshVersion});
        });
        return () => {
            controller.abort();
            olderRequest.current?.abort();
            olderRequest.current = null;
        };
    }, [symbol, queryInterval, refreshVersion, fullHistory]);

    const loadOlder = useCallback(() => {
        if (!current?.hasMore || current.interval !== interval || olderRequest.current || loading || !visible) return;
        const controller = new AbortController();
        olderRequest.current = controller;
        const before = current.items[0].day;
        void stockAnalysis.chart(current.symbol, controller.signal, API_INTERVALS[interval], before, chartPageSize(interval, readChartPeriod())).then(page => {
            if (controller.signal.aborted || !page.paged) return;
            setData(previous => previous?.symbol === current.symbol && previous.interval === interval && previous.items[0].day === before
                ? {...previous, items: [...page.items, ...previous.items], hasMore: page.hasMore} : previous);
            setPriceError(false);
        }).catch(() => {if (!controller.signal.aborted) setPriceError(true);})
            .finally(() => {if (olderRequest.current === controller) olderRequest.current = null;});
    }, [current, interval, loading, visible]);

    const needHistory = paged && (historyVisible || contextRequested);
    useEffect(() => {
        if (!symbol || !needHistory) return;
        const controller = new AbortController();
        void stockAnalysis.prices(symbol, controller.signal).then(rows => {
            if (controller.signal.aborted) return;
            setHistoryError(false);
            setHistory(rows);
        }).catch(() => {if (!controller.signal.aborted) setHistoryError(true);});
        return () => controller.abort();
    }, [symbol, needHistory, refreshVersion]);
    const requestContext = useCallback(() => setContextRequested(true), []);
    return {
        rows: current?.items, loading, priceError: !loading && priceError,
        historyRows: paged ? history : current?.items, historyError: !loading && (paged ? historyError : priceError),
        requestContext, interval: current?.paged ? current.interval : interval, changeInterval,
        loadOlder: current?.hasMore ? loadOlder : undefined,
    };
}
