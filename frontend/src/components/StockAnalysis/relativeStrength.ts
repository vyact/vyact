import type {DailyPrice, IndexClose, StockMarket, StockSymbol} from '../../services/stockAnalysis';
import {isSectorIndex, stockSymbolCode, supportsStockFinancials} from '../../utils/stockSymbols';
import {periodKey, type ChartInterval} from './chartData';
import {MARKET_INDEX_LABELS} from './marketIndexLabels';

type Close = Pick<DailyPrice, 'day' | 'close'>;

export function rsBenchmark(market: StockMarket, symbol: string, exchange?: StockSymbol['exchange']) {
    if (market === 'KR' && isSectorIndex(symbol)) return MARKET_INDEX_LABELS.KR[0];
    if (!supportsStockFinancials(symbol) || symbol.endsWith('=F')) return;
    const indices = MARKET_INDEX_LABELS[market];
    if (market === 'KR') {
        if (exchange === 'KOSDAQ' || symbol.endsWith('.KQ')) return indices[1];
        if (exchange === 'KOSPI' || symbol.endsWith('.KS')) return indices[0];
        return;
    }
    if (market === 'CN') return symbol.endsWith('.SZ') ? indices[1] : symbol.endsWith('.SS') ? indices[0] : undefined;
    return indices[0];
}

export function marketBreadthIndex(market: StockMarket, symbol: string, hasToken: boolean | undefined, benchmark: ReturnType<typeof rsBenchmark>) {
    if (market !== 'KR' || !hasToken) return;
    return benchmark ?? MARKET_INDEX_LABELS.KR.find(index => index.symbol === stockSymbolCode(symbol));
}

export const BREADTH_SESSIONS = 20;
export type BreadthReading = {
    upCnt: number; downCnt: number; flatCnt?: number | null;
    trend?: {indexPercent: number; advances: number};
};

export function advanceDeclineLine(rows: IndexClose[], interval: ChartInterval) {
    const values = new Map<string, {adl: number; breadth: BreadthReading}>();
    const window: number[] = [];
    let total = 0;
    for (const [i, row] of rows.entries()) {
        const {upCnt, downCnt, flatCnt} = row;
        if (upCnt == null || downCnt == null) {
            // A missing session interrupts the comparison, but never resets the cumulative line.
            window.length = 0;
            continue;
        }
        window.push(total);
        if (window.length > BREADTH_SESSIONS) window.shift();
        total += upCnt - downCnt;
        const base = rows[i - BREADTH_SESSIONS]?.close;
        const trend = window.length === BREADTH_SESSIONS && base > 0
            ? {indexPercent: (row.close / base - 1) * 100, advances: total - window[0]} : undefined;
        values.set(periodKey(row.day, interval), {adl: total, breadth: {upCnt, downCnt, flatCnt, trend}});
    }
    return values;
}

export function mansfieldRs(daily: Close[], benchmark: Close[], period: number, interval: ChartInterval) {
    const closes = new Map(benchmark.map(row => [row.day, row.close]));
    const result = new Map<string, {ratio?: number; rs: number | null}>();
    const ratios: number[] = [];
    let week: string | undefined;
    let sum = 0;
    for (const {day, close} of daily) {
        const key = periodKey(day, interval);
        const base = closes.get(day);
        if (!base || base <= 0 || close <= 0) {
            result.set(key, {rs: null});
            continue;
        }
        // Replace the current week's provisional close without changing earlier daily values.
        const current = interval === 'day' ? day : periodKey(day, 'week');
        if (current === week) sum -= ratios.pop()!;
        week = current;
        const ratio = close / base;
        ratios.push(ratio);
        sum += ratio;
        if (ratios.length > period) sum -= ratios.shift()!;
        result.set(key, {ratio, rs: ratios.length === period ? (ratio * period / sum - 1) * 100 : null});
    }
    return result;
}
