import {afterEach, expect, it, vi} from 'vitest';
import {volumeRatio, maBounds, validMaRange, loadTrendFilters, saveTrendFilters, DEFAULT_TREND_QUERY, investorTrends, trendFile} from './investorTrends';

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
    const filters = {volumePeriod: 60, volumeMinPct: 150, market: 'KOSDAQ', marketCap: 'MID_CAP', investor: 'ITC', maPeriod: 60, maMinPct: -3, maMaxPct: 3, order: 'ASC', groupDay: 10, onlyImproved: true};
    saveTrendFilters(filters);
    getItem.mockReturnValue(setItem.mock.calls[0][1]);
    expect(loadTrendFilters()).toEqual(filters);
    expect(getItem).toHaveBeenCalledWith(setItem.mock.calls[0][0]);
    getItem.mockReturnValue(JSON.stringify({...filters, groupDay: 99, extra: true}));
    expect(loadTrendFilters()).toEqual({...filters, groupDay: 1});
    getItem.mockReturnValue('{');
    expect(loadTrendFilters()).toEqual(DEFAULT_TREND_QUERY);
});

it('uses one positive deviation for both inclusive limits', () => {
    expect(maBounds(2.5)).toEqual({maMinPct: -2.5, maMaxPct: 2.5});
    const query = {...DEFAULT_TREND_QUERY, maPeriod: 60};
    for (const percent of [0, -1, 101, undefined, NaN]) {
        expect(validMaRange({...query, ...maBounds(percent)})).toBe(false);
    }
    expect(validMaRange({...query, ...maBounds(2.5)})).toBe(true);
    expect(validMaRange({...query, maMinPct: -1, maMaxPct: 3})).toBe(false);
});

it('compares final-day volume with the selected prior average', () => {
    const row = {ttVol: 2450, avg5V: 2000, avg20V: 1000, avg60V: 0};
    expect(volumeRatio(row, 20)).toBe(245);
    expect(volumeRatio(row, 5)).toBe(122.5);
    expect(volumeRatio(row, 10)).toBeNull();
    expect(volumeRatio(row, 60)).toBeNull();
    expect(volumeRatio({...row, ttVol: 0}, 20)).toBe(0);
});
