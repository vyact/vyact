import {afterEach, expect, it, vi} from 'vitest';
import {loadTrendFilters, saveTrendFilters, DEFAULT_TREND_QUERY, investorTrends, trendFile} from './investorTrends';

afterEach(() => vi.unstubAllGlobals());

it('keeps connection settings out of searches and AI attachments', async () => {
    const response = {startDate: '2026-12-01', endDate: '2026-12-03', trendItems: [{stocksNo: '000001', penInvWon: -100}]};
    const fetchMock = vi.fn().mockResolvedValue(Response.json(response));
    vi.stubGlobal('fetch', fetchMock);
    const query = {...DEFAULT_TREND_QUERY, groupDay: 3, order: 'ASC', investor: 'PEN'};
    const signal = new AbortController().signal;
    const result = await investorTrends.search(query, signal);
    expect(fetchMock).toHaveBeenCalledWith('/api/vyvow/investor-trends', expect.objectContaining({
        method: 'POST', signal, body: JSON.stringify(query), headers: {'Content-Type': 'application/json'},
    }));
    const file = trendFile(result, 'Flows');
    expect(JSON.parse(await file.text())).toEqual({...response, query, currency: 'KRW'});
});

it('does not display upstream error bodies', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('private details', {status: 401})));
    await expect(investorTrends.search(DEFAULT_TREND_QUERY, new AbortController().signal)).rejects.toThrow(/^401$/);
});

it('restores all filters and ignores invalid or unrelated stored data', () => {
    const getItem = vi.fn();
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', {getItem, setItem});
    const filters = {market: 'KOSDAQ', marketCap: 'MID_CAP', investor: 'PEN', order: 'ASC', groupDay: 10, onlyImproved: true};
    saveTrendFilters(filters);
    getItem.mockReturnValue(setItem.mock.calls[0][1]);
    expect(loadTrendFilters()).toEqual(filters);
    expect(getItem).toHaveBeenCalledWith(setItem.mock.calls[0][0]);
    getItem.mockReturnValue(JSON.stringify({...filters, groupDay: 99, extra: true}));
    expect(loadTrendFilters()).toEqual({...filters, groupDay: 1});
    getItem.mockReturnValue('{');
    expect(loadTrendFilters()).toEqual(DEFAULT_TREND_QUERY);
});
