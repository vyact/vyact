import type {TradePrice} from '../../services/manualTrade';
import {stockAnalysis, type StockMarket} from '../../services/stockAnalysis';
import {stockWatchlistKey} from '../../utils/stockSymbols';
import {historyClose, lastClosedDay, type JournalClose} from './journalClose';
import {directCosts, purchaseLegs, type DirectEntry, type TradeLeg} from './useTradeJournal';

type JournalPosition = TradePrice & {purchases: TradeLeg[]; sales: TradeLeg[]};

function tradeLeg({date, price, quantity}: TradeLeg): TradeLeg {
    return {date, price, quantity};
}

export type JournalPriceLoader = (symbols: string[], signal: AbortSignal) => Promise<JournalPosition[]>;

export function journalPriceLoader(market: StockMarket, entries: Map<string, DirectEntry[]>,
    closes: Map<string, JournalClose>): JournalPriceLoader {
    return async (symbols, signal) => {
        const through = lastClosedDay(market);
        const prices: JournalPosition[] = [];
        const pending = new Set<string>();
        for (const symbol of new Set(symbols)) {
            const rows = entries.get(stockWatchlistKey(market, symbol)) ?? [];
            for (const row of rows) {
                if (row.side !== 'BUY') continue;
                const sales = row.sales ?? [];
                const {remaining, average} = directCosts(row, sales);
                if (remaining <= 0) continue;
                const close = closes.get(symbol)?.close ?? null;
                if (close === null) pending.add(symbol);
                prices.push({symbol, average_buy: average, held_shares: remaining, close,
                    purchases: purchaseLegs(row).map(tradeLeg), sales: sales.map(tradeLeg)});
            }
        }
        // Rows outside the viewport may not have requested their daily history yet.
        const missing = [...pending];
        const fetched = new Map<string, number>();
        async function worker() {
            while (missing.length && !signal.aborted) {
                const symbol = missing.pop()!;
                try {
                    const {items} = await stockAnalysis.priceUpdate(symbol, signal);
                    const price = historyClose(items, through);
                    if (price) fetched.set(symbol, price.close);
                } catch {
                    // Never substitute a live quote for a missing close.
                    signal.throwIfAborted();
                }
            }
        }
        await Promise.all(Array.from({length: Math.min(4, missing.length)}, worker));
        signal.throwIfAborted();
        return prices.map(row => ({...row, close: row.close ?? fetched.get(row.symbol) ?? null}));
    };
}
