import {averageBuyPrice, floorToTick, tradeProfit, valuation, type Brokerage, type Strategy} from './manualTrade';
import {stockRequest} from './vyvowStock';

export const RETURN_CAP = 90;
type Quotes = Record<string, {stocksId: number; adjCp: number; adjHp: number}[]>;

export function fetchQuarterlyQuotes(strategy: Strategy, signal: AbortSignal) {
    const stockIds = [...new Set(strategy.positions.map(row => row.stocksId))];
    return stockRequest<Quotes>('stock/quarterly/timeseries', 'POST', signal, {
        stockIds, startDate: strategy.buyDate, endDate: strategy.sellDate,
    });
}

export function quarterlyReturns(strategy: Strategy, account: Brokerage, quotes: Quotes) {
    const dates = Object.keys(quotes).sort();
    const positions = strategy.positions.filter(row => row.buyTtP > 0 && row.buyTtVol > 0);
    const locked = new Map<number, number>();
    const completed = dates[dates.length - 1] === strategy.sellDate;
    return dates.map((date, index) => {
        const latest = index === dates.length - 1;
        const prices = new Map(quotes[date].map(item => [item.stocksId, item]));
        let basis = 0;
        let total = 0;
        const stocks = positions.map(row => {
            const buy = averageBuyPrice(row);
            const sale = row.sellTtVol > 0 ? Math.floor(row.sellTtP / row.sellTtVol) : 0;
            const quote = prices.get(row.stocksId);
            const target = floorToTick(buy * (100 + RETURN_CAP) / 100);
            if (!latest && target > 0 && quote && quote.adjHp >= target && !locked.has(row.id)) {
                locked.set(row.id, completed && sale > 0 ? sale : target);
            }
            // Historical closes simulate holding the original quantity. The last point uses actual fills.
            const price = latest ? (row.status === 'FINISH' ? sale : row.lastP ?? buy)
                : locked.get(row.id) ?? (quote && quote.adjCp > 0 ? floorToTick(quote.adjCp) : null);
            if (price === null) return null;
            const {profit} = latest ? valuation(row, account) : tradeProfit(row.buyTtP, price * row.buyTtVol, account);
            total += profit;
            if (!latest || row.byProgram === 'Y') basis += row.buyTtP;
            return {row, buy, price, locked: latest ? row.status === 'FINISH' && target > 0 && sale >= target : locked.has(row.id), rate: profit / row.buyTtP * 100};
        });
        return {date, stocks, rate: basis > 0 ? total / basis * 100 : null};
    });
}
