import {scheduleMarketRefresh} from './marketRefresh';
import {useEffect, useMemo, useState} from 'react';
import {stockAnalysis, type StockQuote} from '../../services/stockAnalysis';
import {isMarketIndexSymbol, stockSymbolCode} from '../../utils/stockSymbols';

const EMPTY_QUOTES: StockQuote[] = [];
const QUOTE_BATCH_SIZE = 100;

export function retainRequestedQuotes(quotes: StockQuote[], key: string) {
    if (!key) return EMPTY_QUOTES;
    const requested = new Set(key.split(',').map(stockSymbolCode));
    return quotes.filter(quote => requested.has(stockSymbolCode(quote.symbol)));
}

export default function useStockGroupQuotes(symbols: string[], refreshSeconds?: number) {
    const key = [...new Set(symbols.filter(symbol => !isMarketIndexSymbol(symbol)))].sort().join(',');
    const [state, setState] = useState<{key: string; quotes: StockQuote[]; loading: boolean; failed: boolean}>({key: '', quotes: [], loading: false, failed: false});
    useEffect(() => {
        if (!key) return;
        const controller = new AbortController();
        let busy = false;
        const refresh = async () => {
            if (busy) return;
            busy = true;
            const requested = key.split(',');
            try {
                const quotes: StockQuote[] = [];
                for (let start = 0; start < requested.length; start += QUOTE_BATCH_SIZE) {
                    quotes.push(...await stockAnalysis.groupQuotes(requested.slice(start, start + QUOTE_BATCH_SIZE), controller.signal));
                }
                if (!controller.signal.aborted) setState({key, quotes, loading: false, failed: false});
            } catch {
                if (!controller.signal.aborted) setState(current => ({key, quotes: retainRequestedQuotes(current.quotes, key), loading: false, failed: true}));
            } finally {busy = false;}
        };
        void refresh();
        const stop = refreshSeconds ? scheduleMarketRefresh(refresh, refreshSeconds) : undefined;
        return () => {controller.abort(); stop?.();};
    }, [key, refreshSeconds]);
    return useMemo(() => {
        if (state.key === key) return state;
        const quotes = retainRequestedQuotes(state.quotes, key);
        return {key, quotes, loading: !!key && !quotes.length, failed: false};
    }, [state, key]);
}
