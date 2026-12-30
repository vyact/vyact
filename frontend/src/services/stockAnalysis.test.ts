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
                {signal, cache: 'no-store'});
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
            {signal, cache: 'no-store'},
        );
    });
});
