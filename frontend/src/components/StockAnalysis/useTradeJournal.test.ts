import {expect, it, vi} from 'vitest';
import {manualTrade, type Portfolio, type Position} from '../../services/manualTrade';
import {loadPositions, tradeTotals, type Entry} from './useTradeJournal';

vi.mock('../../services/vyvow', () => ({VYVOW_TOKEN_CHANGED: 'token-change'}));
vi.mock('../../services/manualTrade', () => ({manualTrade: {portfolio: vi.fn()}}));

const position = {
    id: 948, stocksNo: '090460.KS', buyTtP: 5184425, buyTtVol: 246, sellTtP: 0, sellTtVol: 0,
    endBuyDate: '2026-12-30T12:51:27', sellDate: '2027-01-29', status: 'RUNNING',
} as Position;

function portfolio(...positions: Position[]) {
    vi.mocked(manualTrade.portfolio).mockResolvedValue({
        accounts: [], strategies: positions.map(row => ({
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
    expect(rows).toEqual([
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
