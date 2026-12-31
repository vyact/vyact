import {afterEach, describe, expect, it, vi} from 'vitest';
import {stockAnalysis} from './stockAnalysis';
import {GLOBAL_INDICATOR_SYMBOLS} from '../utils/stockSymbols';

afterEach(() => vi.unstubAllGlobals());

it('maps compact and legacy daily prices including investor trades', async () => {
    const row = {day: '2026-11-09', open: 100, high: 110, low: 95, close: 105, volume: null,
        tradingValue: 0, investors: {ind: {buyAmount: 0, netVolume: -3, averagePrice: null}}};
    const compact = {d: row.day, o: 100, h: 110, l: 95, c: 105, v: null,
        tv: 0, i: {ind: {ba: 0, nv: -3, ap: null}}};
    vi.stubGlobal('fetch', async () => Response.json([compact, row]));
    expect(await stockAnalysis.prices('050110', new AbortController().signal)).toEqual([row, row]);
});

it('decodes chart bars without changing pagination or legacy fields', async () => {
    const row = {day: '2026-11-09', open: 100, high: 110, low: 95, close: 105, volume: null, upCnt: 0};
    const compact = {d: row.day, o: 100, h: 110, l: 95, c: 105, v: null, uc: 0};
    const page = {items: [compact, row], paged: true, hasMore: true};
    vi.stubGlobal('fetch', async () => Response.json(page));
    expect(await stockAnalysis.chart('402340', new AbortController().signal, '1d', undefined, 500))
        .toEqual({...page, items: [row, row]});
});

describe('chart price freshness', () => {
    it.each(['AAPL', '005930', '7203.T', 'IXIC', 'KS11', 'N225', 'NQ=F'])(
        'requests current prices for %s on every chart load', async symbol => {
            const cached = [{symbol, fetchedAt: Date.now(), rows: [{day: '2026-11-06', close: 100}]}];
            vi.stubGlobal('localStorage', {getItem: () => JSON.stringify(cached)});
            const latest = [{day: '2026-11-09', open: 100, high: 110, low: 95, close: 105, volume: 1000}];
            const fetch = vi.fn(async () => new Response(JSON.stringify(latest), {status: 200}));
            vi.stubGlobal('fetch', fetch);
            const signal = new AbortController().signal;

            expect(await stockAnalysis.prices(symbol, signal)).toEqual(latest);
            expect(await stockAnalysis.prices(symbol, signal)).toEqual(latest);
            expect(fetch).toHaveBeenCalledTimes(2);
            expect(fetch).toHaveBeenLastCalledWith(`/api/stock-analysis/prices/${encodeURIComponent(symbol)}`,
                {signal: expect.any(AbortSignal), cache: 'no-store'});
        },
    );
});


describe('global indicator prices', () => {
    it.each(GLOBAL_INDICATOR_SYMBOLS)('uses the Yahoo-only route for %s', async symbol => {
        const fetch = vi.fn(async () => new Response('[]', {status: 200}));
        vi.stubGlobal('fetch', fetch);
        const signal = new AbortController().signal;
        await stockAnalysis.prices(symbol, signal);
        expect(fetch).toHaveBeenCalledWith(
            `/api/stock-analysis/global-indicators/prices/${encodeURIComponent(symbol)}`,
            {signal: expect.any(AbortSignal), cache: 'no-store'},
        );
    });
});

describe('concurrent stock reads', () => {
    it('shares one pending request while keeping cancellation independent', async () => {
        const fetch = vi.fn(async () => Response.json([]));
        vi.stubGlobal('fetch', fetch);
        const first = new AbortController();
        const other = new AbortController();
        const pending = stockAnalysis.marketIndices(first.signal, 'KR');
        const remaining = stockAnalysis.marketIndices(other.signal, 'KR');
        first.abort();
        await expect(pending).rejects.toMatchObject({name: 'AbortError'});
        await expect(remaining).resolves.toEqual([]);
        expect(fetch).toHaveBeenCalledOnce();
        await stockAnalysis.marketIndices(other.signal, 'KR');
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('aborts the network read when its last subscriber leaves', async () => {
        const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json([]));
        vi.stubGlobal('fetch', fetch);
        const first = new AbortController();
        const second = new AbortController();
        const requests = [first, second].map(c => stockAnalysis.prices('402340', c.signal));
        const network = fetch.mock.calls[0][1]?.signal;
        first.abort();
        expect(network?.aborted).toBe(false);
        second.abort();
        expect(network?.aborted).toBe(true);
        await Promise.allSettled(requests);
    });

    it('keeps different request bodies separate', async () => {
        const fetch = vi.fn(async () => Response.json([]));
        vi.stubGlobal('fetch', fetch);
        const signal = new AbortController().signal;
        await Promise.all(['005930', '402340', '005930'].map(code => stockAnalysis.groupQuotes([code], signal)));
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('prefers legacy keys even when aliases occur last', async () => {
        const row = {day: '2026-12-01', open: 1, high: 2, low: 1, close: 1, volume: null, investors: {ind: {netAmount: 0}}};
        vi.stubGlobal('fetch', async () => Response.json([{...row, c: 3, v: 0, i: {ind: {na: 3}}}]));
        expect(await stockAnalysis.prices('402340', new AbortController().signal)).toEqual([row]);
    });
});

it('keeps a price-only futures quote identifiable when drawing a flat tick', async () => {
    const quote = {day: '2026-12-31', close: 80.94, volume: null, quoteOnly: true};
    vi.stubGlobal('fetch', async () => Response.json({items: [quote], paged: false, hasMore: false}));
    const page = await stockAnalysis.chart('CL=F', new AbortController().signal, '1d', undefined, 500);
    expect(page.items).toEqual([{...quote, open: quote.close, high: quote.close, low: quote.close}]);
});
