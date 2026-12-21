import type {DailyPrice, IndexClose, StockMarket, StockSymbol} from '../../services/stockAnalysis';
import {stockSymbolCode, supportsStockFinancials} from '../../utils/stockSymbols';
import {periodKey, type ChartInterval} from './chartData';
import {MARKET_INDEX_LABELS} from './marketIndexLabels';

type Close = Pick<DailyPrice, 'day' | 'close'>;

export function rsBenchmark(market: StockMarket, symbol: string, exchange?: StockSymbol['exchange']) {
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

export function advanceDeclineLine(rows: IndexClose[], interval: ChartInterval) {
    const values = new Map<string, {adl: number; breadth: IndexClose}>();
    let total = 0;
    for (const row of rows) {
        if (row.upCnt == null || row.downCnt == null) continue;
        total += row.upCnt - row.downCnt;
        values.set(periodKey(row.day, interval), {adl: total, breadth: row});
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
