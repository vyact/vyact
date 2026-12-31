import {stockRequest} from './vyvowStock';

export interface Brokerage {
    id: number; accountName: string; type: string; feeRate?: number; isTest: string;
    ordAbleAmt: number; allowedAmt: number; balEvalAmt: number; outAbleAmt: number;
    fixedDepositAmt: number; fixedWithdrawalAmt: number;
}
export interface Position {
    byProgram?: string; stocksType?: string; sectorName?: string | null; ranking?: number; usingTtP?: number; buyProvisionalTtP?: number; sellProvisionalTtVol?: number;
    id: number; stocksId: number; stocksNo: string; stocksName: string; stocksNameEn?: string;
    status: string; assignedTtP: number; buyTtP: number; sellTtP: number; buyTtVol: number; sellTtVol: number;
    avg5P?: number | null; avg10P?: number | null; avg20P?: number | null; avg30P?: number | null; avg60P?: number | null;
    lastP: number; op: number; detailStrategy: string;
    buyDate: string; sellDate?: string; startBuyDate?: string; endBuyDate?: string;
    startSellDate?: string; endSellDate?: string; sellLevel?: string;
}
export type TradeMode = 'manual' | 'quarterly';
export interface QuarterlyStrategy {
    detailStrategy: string; turnoverLimitRate: number; quarter: number; buyDate: string; sellDate: string; elapsedDays: number;
    maxBudget: number; maxStockBudget: number;
    spiOp: number; spiEndOp: number; spiOpPbr: number; spiCpPbr: number;
    daqOp: number; daqEndOp: number; daqOpPbr: number; daqCpPbr: number;
}
export interface Strategy extends Partial<QuarterlyStrategy> {psId: number; brokerageApiId: number; status: string; positions: Position[]; memo?: string}
export type QuarterlySchedule = Pick<QuarterlyStrategy, 'quarter' | 'buyDate' | 'sellDate'>;
export interface Portfolio {schedules?: QuarterlySchedule[]; accounts: Brokerage[]; strategies: Strategy[]}
export interface Instrument {id: number; stocksNo: string; name: string; nameEn?: string}
export const transactionStatuses = ['ALL', 'REQ_BUY', 'DONE_BUY', 'DONE_BUY_PARTLY', 'REQ_SELL', 'DONE_SELL',
    'DONE_SELL_PARTLY', 'REQ_CANCEL', 'DONE_CANCEL'];
export const transactionOrders = ['CREATED_AT_DESC', 'CREATED_AT_ASC', 'UPDATED_AT_DESC', 'UPDATED_AT_ASC', 'PRICE_DESC', 'PRICE_ASC'];
export const defaultTransactionFilters = {ids: [] as string[], txId: '', txStatus: 'ALL', txOrderBy: transactionOrders[0]};

export function transactionQuery(positions: Position[], filters: typeof defaultTransactionFilters) {
    const txId = filters.txId.trim();
    const sbsIds = positions.filter(row => txId || !filters.ids.length || filters.ids.includes(String(row.id))).map(row => row.id);
    return {sbsIds, txId, txStatus: txId ? 'ALL' : filters.txStatus, txOrderBy: filters.txOrderBy};
}

export function positionCounts(rows: Position[]) {
    return {
        total: rows.length,
        holding: rows.filter(row => row.status !== 'FINISH' && row.buyTtVol > 0).length,
        sold: rows.filter(row => row.status === 'FINISH').length,
    };
}

export interface Transaction {
    txId: string; txSubId?: string; updatedAt?: string;
    id: number; stocksByStrategyId: number; txType: string; txStatus: string; txP: number;
    txVol: number; txCP: number; txCVol: number; createdAt: string;
}
export type Rule = {type: string; subValue1?: string; subValue2?: string};
export const buys = ['BUY_OP', 'BUY_CP', 'BUY_MORNING', 'BUY_AFTERNOON'];
export const maPeriods = ['5', '10', '20', '30', '60'] as const;
export const sells = ['UP_RATE_ON_BUY_PRICE', 'SELL_PRICE', 'STOP_LOSS', 'BELOW_MA'];
export const levels = ['DEPEND_ON_DATE', 'SAFE_SELL', 'STOP_LOSS_SELL', 'BELOW_MA_SELL', 'MODERATE_SELL', 'IMMEDIATELY_SELL'];
export const orderTypes = ['BUY_DEFENSIVE', 'BUY_AGGRESSIVE'];
export function validSellRule(rule: Rule) {
    if (rule.type === 'BELOW_MA') return maPeriods.some(days => days === rule.subValue1);
    return rule.type === 'STOP_LOSS' ? validStopLoss(rule) : Number(rule.subValue1) > 0;
}

export function validStopLoss(rule: Rule) {
    const value = Number(rule.subValue2);
    if (!(value > 0)) return false;
    return rule.subValue1 === 'PRICE' ? Number.isInteger(value) && value <= 2147483647
        : rule.subValue1 === 'RATE' && value <= 100;
}

export function sellPayload(rule: Rule) {
    return rule.type === 'STOP_LOSS' ? {...rule, subValue2: Number(rule.subValue2)} : rule;
}

export interface Conditions {
    buyDate: string; sellDate: string; budget: number; buyConditions: Rule[]; sellConditions: Rule[];
}
export const emptyConditions: Conditions = {buyDate: '', sellDate: '', budget: 0, buyConditions: [], sellConditions: []};

// Vyvow deducts a truncated reserve from each submitted budget.
const RESERVE = 0.0021;
export function conditionsFor(row: Position): Conditions | null {
    try {
        const parsed = JSON.parse(row.detailStrategy);
        parsed.sellConditions ??= [];
        if (!parsed.buyConditions?.every((rule: Rule) => buys.includes(rule.type))
            || !parsed.sellConditions?.every((rule: Rule) => sells.includes(rule.type))) return null;
        return {
            buyDate: parsed.buyDate || row.buyDate, sellDate: parsed.sellDate || row.sellDate || '',
            budget: Math.floor(row.assignedTtP / (1 - RESERVE)),
            buyConditions: parsed.buyConditions.map((rule: Rule) => ({
                type: rule.type, subValue1: String(rule.subValue1 ?? ''), subValue2: String(rule.subValue2 ?? ''),
            })),
            sellConditions: parsed.sellConditions.map((rule: Rule) => ({
                type: rule.type, subValue1: String(rule.subValue1 ?? ''),
                ...(rule.type === 'STOP_LOSS' && {subValue2: String(rule.subValue2 ?? '')}),
            })),
        };
    } catch { return null; }
}

export const DEFAULT_COMMISSION = 0.015;
export const SELL_TAX = 0.20;
export function heldShares(row: Pick<Position, 'status' | 'buyTtVol' | 'sellTtVol'>) {
    return row.status === 'FINISH' ? 0 : Math.max(0, row.buyTtVol - row.sellTtVol);
}

export function valuation(row: Position, account?: Brokerage) {
    const cost = row.buyTtP;
    const price = row.lastP ?? Math.floor(cost / row.buyTtVol);
    const value = row.sellTtP + (row.status === 'FINISH' ? 0 : heldShares(row) * price);
    return tradeProfit(cost, value, account);
}

export function tradeProfit(cost: number, value: number, account?: Brokerage) {
    const rate = account?.feeRate ?? DEFAULT_COMMISSION;
    const fee = cost ? tradeCosts(cost, value, rate) : 0;
    return {fee, profit: cost ? value - fee - cost : 0};
}

export function recoveryRate({total, profit}: Pick<ReturnType<typeof balance>, 'total' | 'profit'>) {
    if (!(profit < 0 && total > 0)) return null;
    const rate = -profit / total * 100;
    return Number.isFinite(rate) ? rate : null;
}

export function balance(account: Brokerage) {
    const available = account.ordAbleAmt - (account.isTest === 'Y' ? 0 : Math.max(0, account.allowedAmt ?? 0));
    const total = [account.outAbleAmt, account.ordAbleAmt, account.balEvalAmt].every(Number.isFinite)
        ? Math.max(account.outAbleAmt, account.ordAbleAmt) + account.balEvalAmt : NaN;
    const deposit = [account.fixedDepositAmt, account.fixedWithdrawalAmt].every(Number.isFinite)
        ? account.fixedDepositAmt - account.fixedWithdrawalAmt : NaN;
    return {available, total, deposit, profit: total - deposit};
}

const root = 'stock/manual';
export interface PurchaseSnapshot {
    psId: number; sbsId: number; buyTtP: number; assignedTtP: number;
    usingTtP: number | null; buyProvisionalTtP: number | null;
}

export function purchaseMatches(portfolio: Portfolio, snapshot: PurchaseSnapshot) {
    const row = portfolio.strategies.find(item => item.psId === snapshot.psId)
        ?.positions.find(item => item.id === snapshot.sbsId);
    return row?.buyTtP === snapshot.buyTtP && row.assignedTtP === snapshot.buyTtP
        && row.usingTtP === snapshot.buyTtP && row.buyProvisionalTtP === snapshot.buyTtP;
}

export const manualTrade = {
    clearTransactions: (signal: AbortSignal) => stockRequest<{acknowledged: boolean}>(
        'stock/quarterly/transactions', 'DELETE', signal, {scope: 'ALL_USERS_ALL_STRATEGIES'}),
    portfolio: (signal: AbortSignal, mode: TradeMode = 'manual', accountId = '', showFinished = false) => {
        const query = mode === 'quarterly' ? new URLSearchParams({
            brokerageApiId: accountId || '0', showFinished: String(showFinished),
        }) : null;
        return stockRequest<Portfolio>(`stock/${mode}${query ? '?' + query : ''}`, 'GET', signal);
    },
    stocks: (signal: AbortSignal) => stockRequest<Instrument[]>(root + '/stocks', 'GET', signal),
    transactions: (positions: Position[], filters: typeof defaultTransactionFilters, signal: AbortSignal) => stockRequest<Transaction[]>(root + '/transactions',
        'POST', signal, transactionQuery(positions, filters)),
    update: (path: 're-register' | 'adjust-prices' | 'create' | 'additional-buy' | 'conditions' | 'sync-purchase' | 'strategy' | 'memo' | 'sell' | `assets/${number}` | `stop/${number}`, body: unknown, signal: AbortSignal, mode: TradeMode) =>
        stockRequest<{psId?: number; status?: string; updated?: boolean}>(`stock/${path.startsWith('stop/') || ['create', 'additional-buy', 'conditions', 'sell', 'adjust-prices', 're-register'].includes(path) ? mode : 'manual'}/${path}`, path === 'additional-buy' ? 'PUT' : 'POST', signal, body),
};

export function chartBuyDay(row: Pick<Position, 'startBuyDate' | 'endBuyDate' | 'buyDate'>, strategyDate?: string) {
    return (row.startBuyDate || row.endBuyDate || strategyDate || row.buyDate)?.slice(0, 10) || undefined;
}

export function chartSellDay(row: Pick<Position, 'endSellDate' | 'sellDate'>, strategyDate?: string) {
    return (row.endSellDate || row.sellDate || strategyDate)?.slice(0, 10) || undefined;
}

export type PositionOrder = 'rate' | 'sellDate';

export function groupPositions(positions: Position[], account: Brokerage, order: PositionOrder, mode: TradeMode = 'manual') {
    const rows = positions.map(row => {
        const {profit, fee} = valuation(row, account);
        const rate = row.buyTtP ? Number((profit / row.buyTtP * 100).toFixed(2)) : 0;
        return {row, profit, fee, rate};
    });
    const saleDay = ({row}: typeof rows[number]) =>
        (row.endSellDate || (mode === 'quarterly' ? row.sellDate : '') || '').slice(0, 10);
    rows.sort((a, b) => {
        const byRate = b.rate - a.rate;
        if (mode === 'manual') {
            const byStatus = Number(a.row.status === 'FINISH') - Number(b.row.status === 'FINISH');
            if (byStatus) return byStatus;
            if (a.row.status !== 'FINISH') return byRate || a.row.id - b.row.id;
        }
        const byDay = saleDay(b).localeCompare(saleDay(a));
        return (order === 'sellDate' ? byDay || byRate : byRate || byDay) || a.row.id - b.row.id;
    });
    return {
        active: rows.filter(item => item.row.status !== 'FINISH'),
        closed: rows.filter(item => item.row.status === 'FINISH'),
        all: rows,
    };
}

export function allocationPurchase(row: Position) {
    return row.endBuyDate ? row.buyTtP : row.buyProvisionalTtP ?? row.buyTtP;
}

export function positionTotals(rows: ReturnType<typeof groupPositions>['all']) {
    return rows.reduce((sum, {row, profit, fee, rate}) => {
        sum.assigned += Math.max(0, row.assignedTtP ?? 0);
        sum.bought += row.buyTtP;
        sum.profit += profit;
        sum.fee += fee;
        if (rate > 0) sum.up++;
        if (rate < 0) sum.down++;
        return sum;
    }, {assigned: 0, bought: 0, profit: 0, fee: 0, up: 0, down: 0});
}

export function localTradeDay(date = new Date()) {
    return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())).toISOString().slice(0, 10);
}

function nextWeekday(today: Date) {
    const buy = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    while (buy.getDay() === 0 || buy.getDay() === 6) buy.setDate(buy.getDate() + 1);
    return buy;
}

export function isSellDateNear(sellDate: string, today = new Date()) {
    return sellDate >= localTradeDay(today) && sellDate <= localTradeDay(nextWeekday(today));
}

export function copyTradeDates(today = new Date()) {
    const buy = nextWeekday(today);
    const sell = new Date(buy);
    sell.setDate(sell.getDate() + 30);
    while (sell.getDay() === 0 || sell.getDay() === 6) sell.setDate(sell.getDate() - 1);
    return {buyDate: localTradeDay(buy), sellDate: localTradeDay(sell)};
}

export function tradeCosts(cost: number, value: number, rate = DEFAULT_COMMISSION) {
    return Math.floor(cost * rate / 100) + Math.floor(value * rate / 100) + Math.floor(value * SELL_TAX / 100);
}

const sellTicks = [[2000, 1], [5000, 5], [20000, 10], [50000, 50], [200000, 100], [500000, 500]] as const;

export type TradePrice = {symbol: string; average_buy: number | null; held_shares: number; close: number | null;
    buy_end_date?: string; planned_sell_date?: string};

export function averageBuyPrice(row: Position) {
    return row.buyTtVol > 0 ? Math.floor(row.buyTtP / row.buyTtVol) : 0;
}

export function priceChange(price: number, base: number) {
    return price > 0 && base > 0 ? Math.round((price - base) / base * 10000) / 100 : null;
}

function sellThreshold(row: Position, rule: Rule, average: number) {
    if (rule.type === 'BELOW_MA') {
        const period = maPeriods.find(days => days === rule.subValue1);
        return period ? row[`avg${period}P`] ?? 0 : 0;
    }
    if (rule.type === 'STOP_LOSS') {
        const threshold = Number(rule.subValue2);
        // Vyvow compares integer quotes directly to the threshold without rounding to a sell tick.
        return rule.subValue1 === 'PRICE' ? threshold : Math.floor(average * (1 - Math.abs(threshold) / 100));
    }
    const value = Number(rule.subValue1);
    const basePrice = rule.type === 'UP_RATE_OP_ON_BUY_DATE' ? row.op : average;
    const raw = basePrice * (1 + value / 100);
    return rule.type === 'SELL_PRICE' ? value : floorToTick(raw);
}

export function floorToTick(raw: number) {
    return roundTradePrice(raw, false);
}

export function roundTradePrice(raw: number, buy: boolean) {
    const tick = sellTicks.find(([limit]) => raw < limit)?.[1] ?? 1000;
    return (buy ? Math.ceil : Math.floor)(raw / tick) * tick;
}

export function sellTarget(row: Position, rule: Rule) {
    const average = averageBuyPrice(row);
    const price = sellThreshold(row, rule, average);
    return {price: price > 0 ? price : null, fromBuy: priceChange(price, average), fromClose: priceChange(price, row.lastP)};
}

export function tradeCards({accounts, strategies}: Portfolio, mode: TradeMode, accountId: string) {
    if (mode === 'manual') return accounts.map(account => ({
        account, strategy: strategies.find(item => item.brokerageApiId === account.id),
    }));
    const byId = new Map(accounts.map(account => [account.id, account]));
    return strategies.flatMap(strategy => {
        const account = byId.get(strategy.brokerageApiId);
        return account && (!accountId || String(account.id) === accountId) ? [{account, strategy}] : [];
    }).sort((a, b) => Number(a.strategy.status === 'FINISH') - Number(b.strategy.status === 'FINISH'));
}

export function quarterLabel({buyDate, quarter}: Partial<QuarterlySchedule>) {
    const year = Number(buyDate?.slice(0, 4)) - (quarter === 4 ? 1 : 0);
    return year && quarter ? year + ' Q' + quarter : '–';
}

export function quarterlySummary(strategy: Strategy, account: Brokerage) {
    return {
        label: quarterLabel(strategy),
        cost: strategy.positions.reduce((sum, row) => sum + (row.byProgram === 'Y' ? row.buyTtP : 0), 0),
        profit: strategy.positions.reduce((sum, row) => sum + valuation(row, account).profit, 0),
    };
}

export function quarterlyTotals(rows: ReturnType<typeof groupPositions>['all']) {
    const totals = positionTotals(rows);
    return rows.reduce((sum, {row}) => {
        sum.sold += row.sellTtP;
        sum.openBuy += (row.op ?? 0) * row.buyTtVol;
        sum.openSell += (row.lastP ?? 0) * row.sellTtVol;
        if (row.endBuyDate) sum.boughtCount++;
        if (row.status === 'FINISH') sum.soldCount++;
        return sum;
    }, {...totals, sold: 0, openBuy: 0, openSell: 0, boughtCount: 0, soldCount: 0});
}

export const quarterlySells = ['UP_RATE_OP_ON_BUY_DATE', 'STOP_LOSS', 'BELOW_MA'];
export function quarterlyConditions(strategy: Strategy) {
    try {
        const data = JSON.parse(strategy.detailStrategy || '');
        const rules = (items: Rule[]) => items.map(rule => ({
            type: rule.type, subValue1: String(rule.subValue1 ?? ''), subValue2: String(rule.subValue2 ?? ''),
        }));
        return {
            quarter: strategy.quarter ?? data.quarter, itemCnt: Number(data.itemCnt), minTradingValue: Number(data.minTradingValue ?? 100000000),
            maxBudget: strategy.maxBudget ?? 0, maxStockBudget: strategy.maxStockBudget ?? 0,
            buyDate: strategy.buyDate ?? '', sellDate: strategy.sellDate ?? '',
            buyConditions: rules(data.buyConditions), sellConditions: rules(data.sellConditions ?? []),
        };
    } catch { return null; }
}

export function newQuarterlyStrategy(accountId: number, source?: Strategy): Strategy {
    return {
        psId: 0, brokerageApiId: source?.brokerageApiId ?? accountId, status: 'REGISTER', positions: [],
        quarter: 0, buyDate: '', sellDate: '', turnoverLimitRate: source?.turnoverLimitRate ?? 15,
        maxBudget: source?.maxBudget ?? 0, maxStockBudget: source?.maxStockBudget ?? 0,
        detailStrategy: source?.detailStrategy || JSON.stringify({itemCnt: 0, buyConditions: [], sellConditions: []}),
    };
}

export type SaleDraft = {id: number; sellDate: string; sellLevel: string};
export type SaleEdits = Record<number, SaleDraft>;

export function editSales(previous: SaleEdits, rows: Position[], patch: Partial<Omit<SaleDraft, 'id'>>) {
    const next = {...previous};
    for (const row of rows) {
        if (row.status === 'FINISH') continue;
        const original = {id: row.id, sellDate: row.sellDate ?? '', sellLevel: row.sellLevel || levels[0]};
        const edited = {...(previous[row.id] ?? original), ...patch};
        if (edited.sellLevel === original.sellLevel && edited.sellDate === original.sellDate) delete next[row.id];
        else next[row.id] = edited;
    }
    return next;
}
