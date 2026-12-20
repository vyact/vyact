import {stockRequest} from './vyvowStock';

export interface Brokerage {
    id: number; accountName: string; type: string; feeRate?: number; isTest: string;
    ordAbleAmt: number; allowedAmt: number; balEvalAmt: number; outAbleAmt: number;
    fixedDepositAmt: number; fixedWithdrawalAmt: number;
}
export interface Position {
    stocksType?: string; ranking?: number; usingTtP?: number; buyProvisionalTtP?: number; sellProvisionalTtVol?: number;
    id: number; stocksId: number; stocksNo: string; stocksName: string; stocksNameEn?: string;
    status: string; assignedTtP: number; buyTtP: number; sellTtP: number; buyTtVol: number; sellTtVol: number;
    lastP: number; op: number; detailStrategy: string;
    buyDate: string; sellDate?: string; startBuyDate?: string; endBuyDate?: string;
    startSellDate?: string; endSellDate?: string; sellLevel?: string;
}
export interface Strategy {psId: number; brokerageApiId: number; status: string; positions: Position[]; memo?: string}
export interface Portfolio {accounts: Brokerage[]; strategies: Strategy[]}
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
export const sells = ['UP_RATE_ON_BUY_PRICE', 'SELL_PRICE', 'STOP_LOSS'];
export const levels = ['DEPEND_ON_DATE', 'SAFE_SELL', 'STOP_LOSS_SELL', 'MODERATE_SELL', 'IMMEDIATELY_SELL'];
export const orderTypes = ['BUY_DEFENSIVE', 'BUY_AGGRESSIVE'];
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
const SELL_TAX = 0.20;
export function valuation(row: Position, account: Brokerage) {
    const cost = row.buyTtP;
    const price = row.lastP ?? Math.floor(cost / row.buyTtVol);
    const value = row.sellTtP + (row.status === 'FINISH' ? 0 : (row.buyTtVol - row.sellTtVol) * price);
    const rate = account.feeRate ?? DEFAULT_COMMISSION;
    const fee = cost ? Math.floor(cost * rate / 100) + Math.floor(value * rate / 100) + Math.floor(value * SELL_TAX / 100) : 0;
    return {fee, profit: cost ? value - fee - cost : 0};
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
    portfolio: (signal: AbortSignal) => stockRequest<Portfolio>(root, 'GET', signal),
    stocks: (signal: AbortSignal) => stockRequest<Instrument[]>(root + '/stocks', 'GET', signal),
    transactions: (positions: Position[], filters: typeof defaultTransactionFilters, signal: AbortSignal) => stockRequest<Transaction[]>(root + '/transactions',
        'POST', signal, transactionQuery(positions, filters)),
    update: (path: 'sync-purchase' | 'strategy' | 'memo' | 'sell' | `assets/${number}` | `stop/${number}`, body: unknown, signal: AbortSignal) =>
        stockRequest<{psId?: number; status?: string; updated?: boolean}>(root + '/' + path, 'POST', signal, body),
};

export type FinishedOrder = 'rate' | 'sellDate';

export function groupPositions(positions: Position[], account: Brokerage, order: FinishedOrder) {
    const rows = positions.map(row => {
        const {profit, fee} = valuation(row, account);
        const rate = row.buyTtP ? Number((profit / row.buyTtP * 100).toFixed(2)) : 0;
        return {row, profit, fee, rate};
    });
    const active = rows.filter(item => item.row.status !== 'FINISH')
        .sort((a, b) => b.rate - a.rate || a.row.id - b.row.id);
    const closed = rows.filter(item => item.row.status === 'FINISH').sort((a, b) => {
        const byDay = (b.row.endSellDate ?? '').slice(0, 10).localeCompare((a.row.endSellDate ?? '').slice(0, 10));
        const byRate = b.rate - a.rate;
        return (order === 'sellDate' ? byDay || byRate : byRate || byDay) || a.row.id - b.row.id;
    });
    return {active, closed, all: [...active, ...closed]};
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

export function copyTradeDates(today = new Date()) {
    const buy = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    while (buy.getDay() === 0 || buy.getDay() === 6) buy.setDate(buy.getDate() + 1);
    const sell = new Date(buy);
    sell.setDate(sell.getDate() + 30);
    while (sell.getDay() === 0 || sell.getDay() === 6) sell.setDate(sell.getDate() - 1);
    return {buyDate: localTradeDay(buy), sellDate: localTradeDay(sell)};
}

// Vyvow rounds percentage-based sell targets down to the tick at the target price.
const sellTicks = [[2000, 1], [5000, 5], [20000, 10], [50000, 50], [200000, 100], [500000, 500]] as const;

export function averageBuyPrice(row: Position) {
    return row.buyTtVol > 0 ? Math.floor(row.buyTtP / row.buyTtVol) : 0;
}

export function sellTarget(row: Position, rule: Rule) {
    const average = averageBuyPrice(row);
    const value = Number(rule.subValue1);
    const raw = average * (1 + value / 100);
    const tick = sellTicks.find(([limit]) => raw < limit)?.[1] ?? 1000;
    const price = rule.type === 'SELL_PRICE' ? value : Math.floor(raw / tick) * tick;
    const rate = (base: number) => price > 0 && base > 0 ? Math.round((price - base) / base * 10000) / 100 : null;
    return {price: price > 0 ? price : null, fromBuy: rate(average), fromClose: rate(row.lastP)};
}
