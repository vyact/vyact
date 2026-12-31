import {expect, it, vi} from 'vitest';
import {manualTrade, type Portfolio, type Position} from '../../services/manualTrade';
import {latestTradeDate, saleSummary, journalGain, loadPositions, tradeTotals, type Entry} from './useTradeJournal';

vi.mock('../../services/vyvow', () => ({VYVOW_TOKEN_CHANGED: 'token-change'}));
vi.mock('../../services/vyvowStock', () => ({stockRequest: vi.fn()}));
vi.spyOn(manualTrade, 'portfolio');

const position = {
    id: 948, lastP: 21350, stocksNo: '090460.KS', buyTtP: 5184425, buyTtVol: 246, sellTtP: 0, sellTtVol: 0,
    endBuyDate: '2026-12-30T12:51:27', sellDate: '2027-01-29', status: 'RUNNING',
} as Position;

function portfolio(...positions: Position[]) {
    vi.mocked(manualTrade.portfolio).mockResolvedValue({
        accounts: [{id: 1, feeRate: 0.0036396} as Portfolio['accounts'][number]], strategies: positions.map(row => ({
            psId: row.id, brokerageApiId: 1, status: row.status, positions: [row],
        })),
    } satisfies Portfolio);
}

it.each(['manual', 'quarterly'] as const)('counts a %s position once across buys and sells', async source => {
    const signal = new AbortController().signal;
    const closed = {...position, id: 931, sellTtP: 5500000, sellTtVol: 246, status: 'FINISH',
        endSellDate: '2026-12-31T09:30:00'};
    portfolio(position, closed, closed, {...position, id: 950, buyTtVol: 0, buyTtP: 0});
    const rows = await loadPositions(source, signal);
    expect(manualTrade.portfolio).toHaveBeenCalledWith(signal, source, '', true);
    expect(rows).toMatchObject([
        {source, id: source + ':948', position, key: 'KR:090460', date: '2026-12-30 12:51:27'},
        {source, id: source + ':931', position: closed, key: 'KR:090460', date: '2026-12-31 09:30:00'},
    ]);
    expect(tradeTotals(rows)).toEqual({BUY: 10368850, SELL: 5500000});
});

it('keeps multiple direct entries alongside a partially sold position', async () => {
    portfolio({...position, sellTtP: 500000, sellTtVol: 20});
    const rows = await loadPositions('manual', new AbortController().signal);
    const buy: Entry = {id: '1', key: 'KR:090460', date: '2026-12-30', source: 'direct', side: 'BUY', quantity: 2, price: 20000};
    expect(rows).toHaveLength(1);
    expect(tradeTotals([...rows, buy, {...buy, id: '2', side: 'SELL'}])).toEqual({BUY: 5224425, SELL: 540000});
});

it('matches the position card including commission and estimated sell tax', async () => {
    portfolio(position);
    const rows = await loadPositions('manual', new AbortController().signal);
    expect(rows[0].fee).toBe(10883);
    expect(journalGain(rows)).toBe(56792);
    expect((rows[0].gain / position.buyTtP * 100).toFixed(2)).toBe('1.10');
});

it('uses a current quote only for the remaining direct shares', () => {
    const buy: Entry = {id: 'a', key: 'US:ABC', date: '2026-01-01', source: 'direct', side: 'BUY', quantity: 2, price: 100};
    const sell: Entry = {...buy, id: 'b', side: 'SELL', price: 110, quantity: 1};
    expect(journalGain([buy])).toBeNull();
    expect(journalGain([buy, sell], 120)).toBe(30);
    expect(journalGain([buy, {...sell, quantity: 2}])).toBe(20);
});

it('keeps partial sales in one purchase and values the unsold shares only', () => {
    const sales = [{price: 120, quantity: 2, date: '2026-01-04'}, {price: 90, quantity: 3, date: '2026-01-03'}];
    const row: Entry = {id: 'a', key: 'US:ABC', date: '2026-01-01', source: 'direct', side: 'BUY', quantity: 10, price: 100, sales};
    expect(saleSummary(row, sales)).toEqual({remaining: 5, proceeds: 510, realized: 10});
    expect(latestTradeDate(row)).toBe('2026-01-04');
    expect(tradeTotals([row])).toEqual({BUY: 1000, SELL: 510});
    expect(journalGain([row], 110)).toBe(60);
});
