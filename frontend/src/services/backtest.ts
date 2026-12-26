import {fetchQuarterlyQuotes, type QuarterlyQuotes} from './quarterlyReturns';
import {floorToTick, priceChange, roundTradePrice, tradeCosts} from './manualTrade';
import {stockRequest} from './vyvowStock';

export const defaultBacktest = {
    startYear: 2019, startQuarter: 2, pickQuarter: 1, market: 'ALL', mc: 'BOTTOM', mcValue: 10,
    tradeTimingPoint: 'OP', adjustedBuyDays: 0, adjustedSellDays: 0, filter1: ['ROE', 'OPR', 'OGR'],
    finalInvestedStockCount: 15, minTradingValue: 100_000_000, investAmt: 100_000_000,
    maxAmtPerStock: 30_000_000, maxProfitRate: 90, turnoverLimitRate: 20, slippage: 0.5, sameInvestAmt: true,
};
export type BacktestQuery = typeof defaultBacktest;
export type Candidate = {
    stocksId: number; stocksNo: string; stocksName: string; stocksNameEn?: string; type: string;
    dayBeforeBuyCp?: number; buyOp: number | null; buyCp: number; buyHp: number; buyLp: number;
    sellOp: number; sellCp: number; sellHp: number; sellLp: number;
    maxHp: number; minLp: number; lowLiquidityValue: number; ranking: number; marketCap: number;
    salesP: number; opProfit: number; netIncome: number; qoqSalesP: number; qoqOpProfit: number; qoqNetIncome: number;
};
type Index = {op: number; hp: number; lp: number; cp: number; pbr: number};
export type BacktestQuarter = {
    year: number; quarter: number; originBuyDate: string; originSellDate: string; closedQuarter: string;
    reportDeadline: string; step1ItemCnt: number; passedFilterMap: Record<string, number>;
    adjusted?: Record<number, {preAdjustmentDate: string; adjustmentRatio: number; memo?: string}>;
    finalItems: Candidate[];
    timeseriesMap?: QuarterlyQuotes;
    chartPadding?: QuarterlyQuotes;
    beforeReportDeadline?: string; afterSellDate?: string;
    topMarketCapItems?: Candidate[];
    agg?: {buyKospi: Index; sellKospi: Index; buyKosdaq: Index; sellKosdaq: Index;
        curSumSaleP?: number; prevSumSaleP?: number; curSumOpProfit?: number; prevSumOpProfit?: number;
        forInvTtP?: number; indInvTtP?: number; insInvTtP?: number; penInvTtP?: number};
    decileRangeResults?: {decileRank: number; selectedCount?: number; decileStocks?: {
        stocksId: number; stocksNo: string; stocksName: string; type: string; sectorName?: string; startCp: number; endCp: number; startOp: number; endOp: number;
        startOriginCp?: number; startOriginOp?: number; endOriginCp?: number; endOriginOp?: number;
        startTotalShares?: number; endTotalShares?: number; revenue?: number; operatingProfit?: number;
        qoqRevenue?: number; qoqOperatingProfit?: number;
    }[]; changeRate: number; equalWeightRate: number;
        riseCount: number; flatCount: number; fallCount: number}[];
};

export async function runBacktest(query: BacktestQuery, defaults: boolean, signal: AbortSignal, refresh?: string) {
    const params = new URLSearchParams({defaults: String(defaults)});
    if (refresh) params.set('refresh', refresh);
    const rows = await stockRequest<BacktestQuarter[]>('stock/backtest?' + params, 'POST', signal, query);
    if (!Array.isArray(rows) || rows.some(row => !Array.isArray(row.finalItems) || !row.year || !row.quarter)) {
        throw new Error('Invalid backtest response');
    }
    return rows;
}

// Redistribute the unused share of capped positions among the remaining stocks.
export function allocate(principal: number, caps: number[]) {
    const amounts = caps.map(() => 0);
    let cash = principal;
    while (cash > 0) {
        const count = caps.filter((cap, i) => cap > amounts[i]).length;
        if (!count || cash < count) break;
        const share = Math.floor(cash / count);
        caps.forEach((cap, i) => {
            const add = Math.min(share, cap - amounts[i]);
            amounts[i] += add;
            cash -= add;
        });
    }
    return amounts;
}

type Quotes = Pick<Candidate, 'buyOp' | 'buyCp' | 'buyHp' | 'buyLp' | 'sellOp' | 'sellCp' | 'sellHp' | 'sellLp'>;

function prices(item: Quotes, timing: string) {
    // Vyvow's makeCpForStock returns 1 for both legs when the opening quote is missing.
    if (item.buyOp == null) return [1, 1];
    switch (timing) {
        case 'OP': return [item.buyOp, item.sellOp];
        case 'HP': return [item.buyHp, item.sellHp];
        case 'LP': return [item.buyLp, item.sellLp];
        case 'AVG': return [Math.round((item.buyHp + item.buyLp) / 2), Math.round((item.sellHp + item.sellLp) / 2)];
        case 'BEST': return [item.buyLp, item.sellHp];
        case 'WORST': return [item.buyHp, item.sellLp];
        default: return [item.buyCp, item.sellCp];
    }
}

function markAtClose(row: BacktestQuarter, timing: string) {
    return row.closedQuarter === 'N' || (timing === 'OP' && Date.now() < Date.parse(row.originSellDate));
}

export function benchmark(row: BacktestQuarter, timing: string, buy: Index, sell: Index) {
    const [entry, exit] = prices({buyOp: buy.op, buyCp: buy.cp, buyHp: buy.hp, buyLp: buy.lp,
        sellOp: sell.op, sellCp: sell.cp, sellHp: sell.hp, sellLp: sell.lp}, timing);
    return priceChange(markAtClose(row, timing) ? sell.cp : exit, entry);
}

function position(row: BacktestQuarter, item: Candidate, q: BacktestQuery, budget: number) {
    const [entry, exit] = prices(item, q.tradeTimingPoint);
    const adjustment = row.adjusted?.[item.stocksId];
    const applied = adjustment && adjustment.preAdjustmentDate >= row.originBuyDate ? adjustment : undefined;
    const ratio = applied?.adjustmentRatio ?? 1;
    const raw = entry * ratio;
    const base = roundTradePrice(raw, true);
    const mark = item.buyOp != null && markAtClose(row, q.tradeTimingPoint);
    // Vyvow uses the entry price as the slippage basis on both legs.
    const slip = raw * (q.slippage / 100);
    const buy = roundTradePrice(raw + slip, true);
    const high = priceChange(item.maxHp, base);
    const low = priceChange(item.minLp, base);
    const hit = high != null && high > q.maxProfitRate;
    const scheduled = floorToTick(Math.max(0, (mark ? item.sellCp : exit) - slip));
    const sell = hit ? floorToTick(base * (1 + q.maxProfitRate / 100)) : scheduled;
    const quantity = buy > 0 && Number.isFinite(sell) ? Math.floor(budget / buy) : 0;
    const cost = quantity ? quantity * buy : 0;
    const proceeds = quantity ? quantity * sell : 0;
    const fee = tradeCosts(cost, proceeds);
    const scheduledValue = scheduled * quantity;
    const scheduledRate = priceChange(scheduledValue - tradeCosts(cost, scheduledValue), cost);
    return {item, adjustment: applied && {...applied, entry}, base, buy, sell, quantity, scheduledRate, cost, proceeds, fee, gain: proceeds - cost - fee, high, low, hit};
}

export function calculateBacktest(rows: BacktestQuarter[], q: BacktestQuery) {
    let assets = q.investAmt;
    const quarters = rows.map(row => {
        const principal = q.sameInvestAmt ? q.investAmt : assets;
        const caps = row.finalItems.map(item => item.lowLiquidityValue > 0 && q.turnoverLimitRate > 0
            ? Math.min(q.maxAmtPerStock, Math.floor(item.lowLiquidityValue * q.turnoverLimitRate / 100)) : q.maxAmtPerStock);
        const amounts = allocate(principal, caps);
        const positions = row.finalItems.map((item, i) => position(row, item, q, amounts[i]));
        const sum = (key: 'cost' | 'gain' | 'fee') => positions.reduce((n, p) => n + p[key], 0);
        const gain = sum('gain');
        assets += gain;
        return {row, positions, principal, gain, cost: sum('cost'), fee: sum('fee'), assets};
    });
    const average = quarters.length && assets >= 0 ? ((assets / q.investAmt) ** (1 / quarters.length) - 1) * 100 : null;
    return {quarters, assets, average, fees: quarters.reduce((n, p) => n + p.fee, 0)};
}

export async function fetchBacktestReturns(data: ReturnType<typeof calculateBacktest>['quarters'][number],
    query: BacktestQuery, signal: AbortSignal) {
    const {row, positions} = data;
    const quotes = row.timeseriesMap ?? await fetchQuarterlyQuotes(positions.map(p => p.item.stocksId), row.originBuyDate, row.originSellDate, signal);
    return backtestDays(data, query, quotes);
}

export function backtestPrices(row: BacktestQuarter, id: number) {
    if (!row.timeseriesMap) return undefined;
    const quotes = {...row.chartPadding, ...row.timeseriesMap};
    return Object.keys(quotes).sort().flatMap(day => {
        const q = quotes[day].find(price => price.stocksId === id);
        if (!q || q.adjOp == null || q.adjLp == null || q.adjHp == null || q.adjCp == null) return [];
        return [{day, open: q.adjOp, high: q.adjHp, low: q.adjLp, close: q.adjCp,
            volume: q.ttVol ?? null, tradingValue: q.ttValue ?? null}];
    });
}

export function backtestDays({row, positions}: ReturnType<typeof calculateBacktest>['quarters'][number],
    query: BacktestQuery, quotes: QuarterlyQuotes) {
    const locked = new Set<number>();
    return Object.keys(quotes).sort().map(date => {
        const prices = new Map(quotes[date].map(q => [q.stocksId, q]));
        let total = 0;
        let cost = 0;
        const stocks = positions.map(p => {
            if (!p.cost) return null;
            const id = p.item.stocksId;
            const quote = prices.get(id);
            // Vyvow checks daily adjusted highs against the executed entry, independently of quarter maxHp.
            const target = floorToTick(p.buy * (1 + query.maxProfitRate / 100));
            if (quote && quote.adjHp > target) locked.add(id);
            if (!quote && !locked.has(id)) return null;
            const price = locked.has(id) ? (p.sell > 0 ? p.sell : target)
                : date === row.originSellDate ? p.sell
                : floorToTick(quote!.adjCp - p.buy * (query.slippage / 100));
            cost += p.cost;
            const value = p.quantity * price;
            const profit = value - p.cost - tradeCosts(p.cost, value);
            total += profit;
            return {row: {id, stocksName: p.item.stocksName, stocksNameEn: p.item.stocksNameEn},
                buy: p.buy, price, locked: locked.has(id), rate: profit / p.cost * 100};
        });
        return {date, stocks, rate: cost ? Number((total / cost * 100).toFixed(2)) : null};
    });
}

export type SavedCondition = {
    id: number; name: string; quarter: number; useStrategy: string;
    memo?: string | null; filters?: string[] | null; conditions: string;
};

export function fetchConditions(signal: AbortSignal) {
    return stockRequest<SavedCondition[]>('stock/backtest/conditions', 'GET', signal);
}

export function loadCondition(row: SavedCondition, slippage: number): BacktestQuery {
    const saved = JSON.parse(row.conditions);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Invalid condition');
    const values = {...defaultBacktest, pickQuarter: row.quarter, slippage};
    for (const key of Object.keys(values) as (keyof BacktestQuery)[]) {
        const value = key === 'filter1' && row.filters?.length ? row.filters : saved[key];
        if (value == null) continue;
        if (key === 'filter1' ? !Array.isArray(value) || !value.every(v => typeof v === 'string')
            : typeof value !== typeof values[key]) throw new Error('Invalid condition field');
        Object.assign(values, {[key]: value});
    }
    return values;
}

export function conditionLabel(row: SavedCondition, strategy: string) {
    return row.useStrategy === 'Y' ? '[' + row.quarter + 'Q ' + strategy + '] - ' + row.name : row.name;
}

export function saveCondition(query: BacktestQuery, fields: {bcId?: number; bcName: string; bcMemo: string; useStrategy: 'Y' | 'N'}, signal: AbortSignal) {
    return stockRequest<SavedCondition[]>('stock/backtest/conditions', 'POST', signal, {...query, ...fields});
}

export function openingChange(items: Candidate[]) {
    const valid = items.filter((item): item is Candidate & {buyOp: number; dayBeforeBuyCp: number} =>
        item.dayBeforeBuyCp != null && item.buyOp != null);
    if (!valid.length) return null;
    const rates = valid.map(item => item.dayBeforeBuyCp ? (item.buyOp - item.dayBeforeBuyCp) / item.dayBeforeBuyCp * 100 : 0);
    const mean = rates.reduce((sum, n) => sum + n, 0) / rates.length;
    const deviation = Math.sqrt(rates.reduce((sum, n) => sum + (n - mean) ** 2, 0) / rates.length);
    return {rate: priceChange(valid.reduce((n, s) => n + s.buyOp, 0), valid.reduce((n, s) => n + (s.dayBeforeBuyCp ?? 0), 0)), deviation};
}
