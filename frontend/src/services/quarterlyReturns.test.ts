import {expect, it} from 'vitest';
import {quarterlySummary, type Brokerage, type Position, type Strategy} from './manualTrade';
import {quarterlyReturns} from './quarterlyReturns';

const account = {feeRate: 0.015} as Brokerage;
const row = {id: 1, stocksId: 5, buyTtP: 100000, buyTtVol: 10, sellTtVol: 4, sellTtP: 44000,
    lastP: 12000, byProgram: 'Y'} as Position;
const strategy = {positions: [row], sellDate: '2027-03-30'} as Strategy;
const quote = {stocksId: 5, adjCp: 11009, adjHp: 12000};

it('sorts sessions, rounds to ticks, deducts fees and tax, then uses partial sales on the last day', () => {
    const days = quarterlyReturns(strategy, account, {'2026-11-18': [], '2026-11-17': [quote]});
    expect(days[0].rate).toBeCloseTo(9.749);
    expect(days[1].rate).toBeCloseTo(15.736);
    expect(days[1].stocks[0]?.price).toBe(12000);
});

it('locks at the exact target after a missing quote and keeps the lock across missing sessions', () => {
    const days = quarterlyReturns(strategy, account, {a: [], b: [{...quote, adjHp: 19000}], c: [], d: [quote]});
    expect(days.map(day => day.stocks[0]?.price)).toEqual([undefined, 19000, 19000, 12000]);
    expect(days[0].rate).toBeNull();
});

it('weights historical costs, skips unfilled orders and matches the quarterly card on the final day', () => {
    const finished = {...row, id: 2, stocksId: 6, buyTtP: 200000, status: 'FINISH', sellTtVol: 10,
        sellTtP: 180000, byProgram: 'N'};
    const basket = {...strategy, positions: [row, finished, {...row, id: 3, buyTtP: 0, buyTtVol: 0}]};
    const days = quarterlyReturns(basket, account, {a: [quote, {...quote, stocksId: 6, adjCp: 18000}], b: []});
    expect(days[0].rate).toBeCloseTo((9749 - 20417) / 3000);
    const card = quarterlySummary(basket, account);
    expect(days[1].rate).toBeCloseTo(card.profit / card.cost * 100);
    expect(days[1].stocks.map(item => item?.price)).toEqual([12000, 18000]);
    expect(quarterlyReturns(strategy, account, {})).toEqual([]);
});

it('marks a completed sale at the tick-rounded cap even when net return is below 90%', () => {
    const sold = {...row, status: 'FINISH', buyTtP: 92700, sellTtVol: 10, sellTtP: 176100};
    const days = quarterlyReturns({...strategy, positions: [sold]}, account,
        {a: [quote], b: [{...quote, adjHp: 17610}], c: []});
    expect(days.map(day => day.stocks[0]?.locked)).toEqual([false, true, true]);
    expect(days[2].rate).toBeLessThan(90);
    expect(quarterlyReturns({...strategy, positions: [{...sold, sellTtP: 175000}]}, account,
        {a: [], b: []})[1].stocks[0]?.locked).toBe(false);
});
