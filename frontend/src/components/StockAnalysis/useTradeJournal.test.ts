import {expect, it} from 'vitest';
import {directCosts, latestTradeDate, saleSummary, journalGain, tradeTotals, type DirectEntry} from './useTradeJournal';

it('uses a current quote only for the remaining direct shares', () => {
    const buy: DirectEntry = {id: 'a', key: 'US:ABC', date: '2026-01-01', source: 'direct', side: 'BUY', quantity: 2, price: 100};
    const sell: DirectEntry = {...buy, id: 'b', side: 'SELL', price: 110, quantity: 1};
    expect(journalGain([buy])).toBeNull();
    expect(journalGain([buy, sell], 120)).toBe(30);
    expect(journalGain([buy, {...sell, quantity: 2}])).toBe(20);
});

it('keeps partial sales in one purchase and values the unsold shares only', () => {
    const sales = [{price: 120, quantity: 2, date: '2026-01-04'}, {price: 90, quantity: 3, date: '2026-01-03'}];
    const row: DirectEntry = {id: 'a', key: 'US:ABC', date: '2026-01-01', source: 'direct', side: 'BUY', quantity: 10, price: 100, sales};
    expect(saleSummary(row, sales)).toEqual({remaining: 5, proceeds: 510, realized: 10});
    expect(latestTradeDate(row)).toBe('2026-01-04');
    expect(tradeTotals([row])).toEqual({BUY: 1000, SELL: 510});
    expect(journalGain([row], 110)).toBe(60);
});

it('recovers buy, sale and tax costs at the remaining shares break-even price', () => {
    const fees = {buy: 1, sell: 1, tax: 2};
    const buy: DirectEntry = {id: 'a', key: 'US:ABC', date: '2026-01-01', source: 'direct', side: 'BUY', quantity: 10, price: 100};
    const sales = [{quantity: 4, price: 120, date: '2026-01-02'}];
    const result = directCosts(buy, sales, fees);
    expect(result.charges).toBeCloseTo(24.4);
    expect(result.realized).toBeCloseTo(61.6);
    expect(result.breakEven).toBeCloseTo((1010 - 480 * 0.97) / (6 * 0.97));
    expect(journalGain([{...buy, sales}], result.breakEven, fees)).toBeCloseTo(0);
    const closed = [...sales, {quantity: 6, price: 110, date: '2026-01-03'}];
    expect(directCosts(buy, closed, fees).breakEven).toBeNull();
    expect(journalGain([{...buy, sales: closed}], null, fees)).toBeCloseTo(95.8);
});
