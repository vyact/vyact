import {defaultTransactionFilters, floorToTick, tradeProfit, transactionQuery, type Brokerage, type Strategy, type Transaction} from './manualTrade';
import {fetchOrders, positionHistory, type QuarterlyOrder} from './quarterlyFills';
import {stockRequest} from './vyvowStock';

export const RETURN_CAP = 90;
export type QuarterlyQuotes = Record<string, {stocksId: number; adjCp: number; adjHp: number; adjOp?: number; adjLp?: number; ttVol?: number; ttValue?: number}[]>;

export function fetchQuarterlyQuotes(stockIds: number[], startDate: string | undefined, endDate: string | undefined, signal: AbortSignal) {
    return stockRequest<QuarterlyQuotes>('stock/quarterly/timeseries', 'POST', signal, {stockIds, startDate, endDate});
}

export async function fetchQuarterlyReturns(strategy: Strategy, account: Brokerage, signal: AbortSignal) {
    const stockIds = [...new Set(strategy.positions.map(row => row.stocksId))];
    if (!stockIds.length) return [];
    const query = transactionQuery(strategy.positions, defaultTransactionFilters);
    const [quotes, orders] = await Promise.all([
        fetchQuarterlyQuotes(stockIds, strategy.buyDate, strategy.sellDate, signal),
        fetchOrders(size => stockRequest<Transaction[]>('stock/manual/transactions', 'POST', signal, {...query, size})),
    ]);
    return quarterlyReturns(strategy, account, quotes, orders);
}

export function quarterlyReturns(strategy: Strategy, account: Brokerage, quotes: QuarterlyQuotes,
    orders: QuarterlyOrder[], today?: string) {
    const history = positionHistory(orders, today);
    const positions = strategy.positions.filter(row => row.buyTtP > 0 && row.buyTtVol > 0)
        .map(row => ({row, at: history(row)}));
    return Object.keys(quotes).sort().map(date => {
        const prices = new Map(quotes[date].map(item => [item.stocksId, item.adjCp]));
        let basis = 0;
        let total = 0;
        let complete = true;
        const stocks = positions.map(({row, at}) => {
            const point = at(date, prices.get(row.stocksId));
            if (point === null) complete = false;
            if (!point) return null;
            const {profit} = tradeProfit(point.cost, point.value, account);
            total += profit;
            basis += point.basis;
            const target = floorToTick(point.buyPrice * (100 + RETURN_CAP) / 100);
            return {row, buy: point.buyPrice, price: point.price, locked: point.sold && target > 0 && point.price >= target,
                rate: profit / point.cost * 100};
        });
        return {date, stocks, rate: complete && basis > 0 ? total / basis * 100 : null};
    });
}
