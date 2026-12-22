import {expect, it} from 'vitest';
import {quarterlySummary, type Brokerage, type Position, type Strategy} from './manualTrade';
import {fetchOrders} from './quarterlyFills';
import {quarterlyReturns} from './quarterlyReturns';

const account = {feeRate: 0.015} as Brokerage;
const row = {id: 1, stocksId: 5, buyTtP: 100000, buyTtVol: 10, sellTtVol: 4, sellTtP: 44000,
    lastP: 12000, byProgram: 'Y'} as Position;
const strategy = {positions: [row], sellDate: '2027-03-30'} as Strategy;
const quote = {stocksId: 5, adjCp: 12000, adjHp: 20000};
const first = '2026-12-18';
const second = '2026-12-21';
const third = '2026-12-22';
const buy = {stocksByStrategyId: 1, txType: 'BUY', txCVol: 10, txCP: 10000, createdAt: first + 'T09:01:00'};
const sale = {...buy, txType: 'SELL', txCVol: 4, txCP: 11000, createdAt: second + 'T11:00:00'};

it('keeps yesterday’s partial sale and basis when a new session and additional purchase arrive', () => {
    const before = quarterlyReturns(strategy, account, {[second]: [quote]}, [buy, sale], second);
    const next = {...row, buyTtVol: 12, buyTtP: 126000, lastP: 14000};
    const after = quarterlyReturns({...strategy, positions: [next]}, account,
        {[third]: [], [second]: [quote], [first]: [quote]},
        [{...buy, txCVol: 2, txCP: 13000, createdAt: third}, sale, buy, {...buy, txCVol: 0}], third);
    expect(after[0].rate).toBeCloseTo(19.727);
    expect(after[0].stocks[0]?.locked).toBe(false);
    expect(after[1].rate).toBeCloseTo(15.736);
    expect(after[1].rate).toBe(before[0].rate);
    expect(after[1].stocks[0]?.buy).toBe(10000);
    expect(after[2].stocks[0]?.buy).toBe(10500);
});

it('retains the realized sale instead of revaluing at a later close, even without a quote', () => {
    const sold = {...row, status: 'FINISH', buyTtP: 335290, sellTtVol: 10, sellTtP: 425250};
    const basket = {...strategy, positions: [sold]};
    const orders = [{...buy, txCP: 33529}, {...sale, txCP: 42525, txCVol: 10}];
    const days = quarterlyReturns(basket, account, {[second]: [{...quote, adjCp: 51400}], [third]: []}, orders, third);
    expect(days[0].stocks[0]?.price).toBe(42525);
    expect(days[0].rate).toBe(days[1].rate);
    expect(days[0].rate).toBeCloseTo(26.54, 1);
});

it('uses program capital for every session and excludes unfilled orders and future purchases', () => {
    const extra = {...row, id: 2, stocksId: 6, byProgram: 'N', sellTtP: 0, sellTtVol: 0};
    const basket = {...strategy, positions: [row, extra, {...row, id: 3, buyTtP: 0, buyTtVol: 0}]};
    const days = quarterlyReturns(basket, account, {[first]: [quote], [second]: [quote, {...quote, stocksId: 6}], [third]: []},
        [buy, sale, {...buy, stocksByStrategyId: 2, createdAt: second}], third);
    expect(days[0].stocks).toHaveLength(2);
    expect(days[0].stocks[1]).toBeNull();
    const card = quarterlySummary(basket, account);
    expect(days[1].rate).toBeCloseTo(card.profit / card.cost * 100);
    expect(days[2].rate).toBe(days[1].rate);
});

it('marks MAX only on actual execution, including tick rounding and cleared single-day orders', () => {
    const sold = {...row, status: 'FINISH', buyTtP: 92700, sellTtVol: 10, sellTtP: 176100,
        startBuyDate: first, endBuyDate: first, startSellDate: second, endSellDate: second};
    const days = quarterlyReturns({...strategy, positions: [sold]}, account,
        {[first]: [quote], [second]: [], [third]: []}, [], third);
    expect(days.map(day => day.stocks[0]?.locked)).toEqual([false, true, true]);
    expect(days[1].rate).toBeLessThan(90);
});

it('leaves gaps for unknown partial fills or missing prices instead of fabricating returns', () => {
    const days = quarterlyReturns(strategy, account, {[first]: [], [second]: [quote], [third]: []}, [buy], third);
    expect(days.map(day => day.rate)).toEqual([null, null, expect.any(Number)]);
    expect(quarterlyReturns(strategy, account, {[first]: []}, [buy, sale], third)[0].rate).toBeNull();
});

it('requests beyond the default 300 order limit', async () => {
    const orders = Array(301).fill(buy);
    expect(await fetchOrders(async size => orders.slice(0, size))).toHaveLength(301);
});
