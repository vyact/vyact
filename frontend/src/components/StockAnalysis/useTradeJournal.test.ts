import {expect, it} from 'vitest';
import {tradeCharges, directCosts, latestTradeDate, saleLimits, saleSummary, journalGain, journalValuation, tradeTotals, type DirectEntry} from './useTradeJournal';

import {recoveryRate} from '../../services/manualTrade';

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

it.each([[0.022, 8135], [0.2, 42616]])('charges %s%% tax only on split sales', (tax, expected) => {
    const buy = {price: 176100, quantity: 110, date: '2026-12-31'};
    const sales = [100, 10].map(quantity => ({...buy, quantity}));
    const rates = {buy: 0.01, sell: 0.01, tax};
    const result = directCosts(buy, sales, rates, 'KRW');
    expect(result.charges).toBeCloseTo(expected);
    expect(result.realized).toBeCloseTo(-expected);
    expect(directCosts(buy, [], rates, 'KRW').charges).toBe(1937);
});

it('truncates each KRW commission and sale tax before aggregating the journal', () => {
    const buy: DirectEntry = {id: '1', key: 'KR:005930', source: 'direct', side: 'BUY',
        price: 176100, quantity: 110, date: '2026-12-31'};
    const sales = [100, 10].map(quantity => ({...buy, quantity}));
    const fees = {buy: 0.015, sell: 0.015, tax: 0.2};
    expect(directCosts(buy, sales, fees, 'KRW')).toMatchObject({charges: 44552, realized: -44552});
    expect(journalGain([{...buy, sales}], null, fees, 'KRW')).toBe(-44552);
});

it.each(['KRW', 'JPY', 'TWD', 'USD', 'HKD', 'CNY'])('uses settlement precision for %s', currency => {
    const whole = ['KRW', 'JPY', 'TWD'].includes(currency);
    const rates = {buy: 1, sell: 1, tax: 2};
    const costs = tradeCharges(123.99, 'SELL', rates, currency);
    expect(costs.commission).toBe(whole ? 1 : 1.23);
    expect(costs.tax).toBe(whole ? 2 : 2.47);
});

it('uses the moving average at each sale and includes later purchases in the totals', () => {
    const row: DirectEntry = {id: '1', key: 'KR:005930', source: 'direct', side: 'BUY',
        date: '2026-01-01', price: 100, quantity: 10,
        purchases: [{date: '2026-01-03', price: 200, quantity: 5}]};
    const sales = [{date: '2026-01-02', price: 120, quantity: 5}];
    const entries = [{...row, sales}];
    expect(directCosts(row, sales)).toMatchObject({remaining: 10, average: 150, realized: 100, breakEven: 140});
    expect(tradeTotals(entries)).toEqual({BUY: 2000, SELL: 600});
    expect(journalGain(entries, 180)).toBe(400);
    expect(saleLimits(row, sales).get(sales[0])).toBe(10);
    expect(latestTradeDate(entries[0])).toBe('2026-01-03');
    expect(directCosts(row, [{...sales[0], quantity: 11}]).oversold).toBe(true);
});

it('recovers losses from remaining net holdings only, excluding prior sale proceeds', () => {
    const buy: DirectEntry = {id: '1', key: 'KR:005930', source: 'direct', side: 'BUY',
        date: '2026-01-01', price: 100, quantity: 10};
    const sold = {...buy, price: 100, quantity: 5};
    const partial = journalValuation([{...buy, sales: [sold]}], 80)!;
    expect(partial).toEqual({gain: -100, heldValue: 400});
    expect(recoveryRate({total: partial.heldValue, profit: partial.gain})).toBe(25);
    expect(journalValuation([buy], 80, {buy: 1, sell: 1, tax: 2}, 'KRW')).toEqual({gain: -234, heldValue: 776});
    expect(journalValuation([{...buy, sales: [{...buy, price: 80}]}])).toEqual({gain: -200, heldValue: 0});
});
