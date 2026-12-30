import {describe, expect, it, vi, afterEach} from 'vitest';
import {sectorHistory, stockAnalysis, type ChartPage} from '../../services/stockAnalysis';
import {chartPageSize, loadChartSeries, mergeLatest, refreshChartPage} from './useChartPages';

afterEach(() => vi.unstubAllGlobals());

function page(days: string[], hasMore: boolean, close = 100): ChartPage {
    return {paged: true, hasMore, items: days.map(day => ({day, open: 100, high: 110, low: 90, close, volume: 10}))};
}

describe('chart pages', () => {
    it('refreshes overlapping bars and reloads after a gap', async () => {
        const current = page(['2026-01-02', '2026-01-05'], false);
        const latest = page(['2026-01-05', '2026-01-06'], true, 105);
        const fetch = vi.fn()
            .mockResolvedValueOnce(Response.json(latest))
            .mockResolvedValueOnce(Response.json(page(['2026-02-05'], true)))
            .mockResolvedValueOnce(Response.json(current));
        vi.stubGlobal('fetch', fetch);
        const signal = new AbortController().signal;
        expect(await refreshChartPage('402340', signal, 'day', current.items)).toEqual(latest);
        expect(fetch.mock.calls[0][0]).toContain('interval=1d&refresh=true');
        expect(await refreshChartPage('402340', signal, 'day', current.items)).toEqual(current);
        expect(fetch.mock.calls[2][0]).not.toContain('refresh=true');
    });

    it('uses complete daily history for dated trades even on weekly charts', async () => {
        const rows = page(['2019-01-02', '2026-12-24'], false).items;
        const fetch = vi.fn(async () => Response.json(rows));
        vi.stubGlobal('fetch', fetch);
        const signal = new AbortController().signal;
        expect(await loadChartSeries('005930', signal, 'week', true)).toEqual({items: rows, paged: false, hasMore: false});
        expect(fetch).toHaveBeenCalledWith('/api/stock-analysis/prices/005930', {signal: expect.any(AbortSignal), cache: 'no-store'});
    });

    it('requests five years of daily bars with the first page and keeps weekly queries compact', async () => {
        const fetch = vi.fn(async () => Response.json(page([], false)));
        vi.stubGlobal('fetch', fetch);
        const signal = new AbortController().signal;
        await stockAnalysis.chart('005930', signal, '1d', undefined, chartPageSize('day', 60));
        expect(fetch).toHaveBeenCalledWith('/api/stock-analysis/chart/005930?interval=1d&limit=1930', {signal: expect.any(AbortSignal), cache: 'no-store'});
        expect(chartPageSize('week', 60)).toBe(500);
    });

    it('replaces a partial week when its closing date advances', () => {
        const previous = page(['2026-01-02', '2026-01-05'], false);
        const latest = page(['2026-01-06'], true);
        expect(mergeLatest(previous, latest, 'week').items).toEqual([previous.items[0], ...latest.items]);
    });

    it('keeps older bars and replaces overlapping dates on refresh', () => {
        const previous = page(['2026-01-02', '2026-01-05', '2026-01-06'], false);
        const latest = page(['2026-01-06', '2026-01-07'], true, 105);
        expect(mergeLatest(previous, latest)).toEqual({
            paged: true, hasMore: false, items: [...previous.items.slice(0, 2), ...latest.items],
        });
    });

    it('uses the public index code and sends the exclusive cursor only for earlier pages', async () => {
        const fetch = vi.fn(async () => Response.json(page([], false)));
        vi.stubGlobal('fetch', fetch);
        const signal = new AbortController().signal;
        await stockAnalysis.chart('^KQ11', signal, '1wk');
        await stockAnalysis.chart('^KQ11', signal, '1wk', '2026-01-05');
        expect(fetch.mock.calls).toEqual([
            ['/api/stock-analysis/chart/KQ11?interval=1wk', {signal: expect.any(AbortSignal), cache: 'no-store'}],
            ['/api/stock-analysis/chart/KQ11?interval=1wk&before=2026-01-05', {signal: expect.any(AbortSignal), cache: 'no-store'}],
        ]);
    });
});

it.each([['day', '1d'], ['month', '1mo']] as const)('loads all sector %s pages in chronological order', async (interval, api) => {
    const fetch = vi.fn()
        .mockResolvedValueOnce(Response.json(page(['2026-02-27'], true)))
        .mockResolvedValueOnce(Response.json(page(['2026-01-30'], false)));
    vi.stubGlobal('fetch', fetch);
    const rows = await sectorHistory('KRSEC-E-79', new AbortController().signal, interval);
    expect(rows.map(row => row.day)).toEqual(['2026-01-30', '2026-02-27']);
    expect(fetch.mock.calls[1][0]).toContain(`chart/KRSEC-E-79?interval=${api}&before=2026-02-27`);
});
