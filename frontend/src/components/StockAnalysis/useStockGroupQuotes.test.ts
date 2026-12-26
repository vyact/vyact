import {expect, it} from 'vitest';
import {retainRequestedQuotes} from './useStockGroupQuotes';

it('keeps price and change for remaining favorites while the next request is pending', () => {
    const quote = {symbol: '082740.KS', date: '2026-12-24', price: 29700, change: -1.66, marketCap: 1};
    const previous = [quote, {...quote, symbol: '039490'}];
    expect(retainRequestedQuotes(previous, '082740')).toEqual([quote]);
    expect(retainRequestedQuotes(previous, '126340')).toEqual([]);
    expect(retainRequestedQuotes(previous, '')).toEqual([]);
});
