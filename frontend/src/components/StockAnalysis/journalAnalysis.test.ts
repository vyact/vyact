import {expect, it, vi} from 'vitest';
import {stockAnalysis} from '../../services/stockAnalysis';
import {journalPriceLoader} from './journalAnalysis';
import type {DirectEntry} from './useTradeJournal';

vi.mock('../../services/stockAnalysis', () => ({stockAnalysis: {priceUpdate: vi.fn()}}));

it('sends only open purchases with their own sale history and remaining shares', async () => {
    const buy = {date: '2026-01-02', price: 176100, quantity: 110};
    const sale = {date: '2026-01-05', price: 174000, quantity: 10};
    const row: DirectEntry = {...buy, id: '1', key: 'KR:005930', source: 'direct', side: 'BUY'};
    const entries = new Map<string, DirectEntry[]>([[row.key, [
        {...row, sales: [sale]}, {...row, id: '2', sales: [sale, {...sale, quantity: 100}]},
        {...row, id: '3', side: 'SELL'}, {...row, id: '4'},
    ]], ['KR:000660', [row]]]);
    const load = journalPriceLoader('KR', entries, new Map([['005930', {day: sale.date, close: 175000}]]));
    const common = {symbol: '005930', average_buy: buy.price, close: 175000, purchases: [buy]};
    expect(await load(['005930'], new AbortController().signal)).toEqual([
        {...common, held_shares: 100, sales: [sale]},
        {...common, held_shares: 110, sales: []},
    ]);
    expect(stockAnalysis.priceUpdate).not.toHaveBeenCalled();
});

it('loads a missing close once per selected symbol', async () => {
    const row: DirectEntry = {id: '1', key: 'US:NVDA', source: 'direct', side: 'BUY',
        date: '2026-01-02', quantity: 0.5, price: 100.2};
    vi.mocked(stockAnalysis.priceUpdate).mockResolvedValue({items: [{day: row.date, close: 120.5}]} as Awaited<ReturnType<typeof stockAnalysis.priceUpdate>>);
    const load = journalPriceLoader('US', new Map([[row.key, [row, {...row, id: '2'}]]]), new Map());
    expect((await load(['NVDA'], new AbortController().signal)).map(item => item.close)).toEqual([120.5, 120.5]);
    expect(stockAnalysis.priceUpdate).toHaveBeenCalledTimes(1);
});

it('includes all buys and partial sales for one position without exposing storage metadata', async () => {
    const buy = {price: 100, quantity: 10, date: '2026-01-01'};
    const sale = {price: 110, quantity: 5, date: '2026-01-02'};
    const next = {price: 200, quantity: 5, date: '2026-01-03'};
    const row: DirectEntry = {...buy, id: 'private', key: 'KR:005930', side: 'BUY', source: 'direct',
        purchases: [next], sales: [sale]};
    const load = journalPriceLoader('KR', new Map([[row.key, [row]]]), new Map([['005930', {day: next.date, close: 180}]]));
    expect(await load(['005930'], new AbortController().signal)).toEqual([
        {symbol: '005930', average_buy: 150, held_shares: 10, close: 180, purchases: [buy, next], sales: [sale]},
    ]);
});
