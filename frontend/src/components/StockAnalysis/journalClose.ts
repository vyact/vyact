import type {SidebarQuote} from './StockSidebarQuote';
import type {StockMarket} from '../../services/stockAnalysis';
import {MARKET_TIME_ZONES} from './marketRefresh';

const regularEnd: Record<StockMarket, string> = {
    KR: '15:30', JP: '15:30', TW: '13:30', HK: '16:10', CN: '15:00', US: '16:00',
};

// Exclude the still-forming daily candle in the exchange's local time.
export function lastClosedDay(market: StockMarket, now = new Date()) {
    const local = new Intl.DateTimeFormat('sv-SE', {timeZone: MARKET_TIME_ZONES[market],
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'}).format(now);
    const day = local.slice(0, 10);
    return local.slice(-5) >= regularEnd[market] ? day : new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10);
}

export function quoteClose(quote: SidebarQuote | undefined, through: string) {
    if (!quote?.date || quote.date > through) return;
    const close = quote.session === 'premarket' ? quote.regularPrice : quote.regularPrice ?? quote.price;
    const change = quote.regularPrice != null ? quote.regularChange : quote.change;
    if (close && close > 0) return {day: quote.date, close, change};
}

export function historyClose(rows: {day: string; close: number}[], through: string) {
    let latest: typeof rows[number] | undefined;
    let previous: typeof latest;
    for (const row of rows) {
        if (row.day > through || !(row.close > 0)) continue;
        if (!latest || row.day > latest.day) {
            previous = latest;
            latest = row;
        } else if (row.day < latest.day && (!previous || row.day > previous.day)) previous = row;
    }
    if (latest) return {day: latest.day, close: latest.close, change: previous ? (latest.close / previous.close - 1) * 100 : null};
}

export type JournalClose = {day: string; close: number; change?: number | null};
