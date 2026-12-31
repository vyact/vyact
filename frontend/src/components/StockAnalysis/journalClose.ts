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
    if (close && close > 0) return {day: quote.date, close};
}
