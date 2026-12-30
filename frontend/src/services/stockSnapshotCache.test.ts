import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {MarketSectorMap} from './stockAnalysis';

const map: MarketSectorMap = {date: '2026-11-05', quoteDate: '2026-11-06', sectors: [
    {name: 'Technology', weight: 100, change: 1, stocks: [{symbol: 'AAPL', name: 'Apple', weight: 100, price: 342.37, change: 1}]},
]};

beforeEach(() => {
    vi.resetModules();
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value)});
});

describe('stock snapshot cache', () => {
    it('restores the last market snapshot after module reload and keeps markets separate', async () => {
        const {stockSnapshotCache: cache} = await import('./stockSnapshotCache');
        cache.writeMap('US', map);
        vi.resetModules();
        const {stockSnapshotCache: restored} = await import('./stockSnapshotCache');
        expect(restored.readMap('US')).toEqual(map);
        expect(restored.readMap('KR')).toBeUndefined();
    });
    it('normalizes legacy Korean directory and sector snapshots without losing exchange info', async () => {
        const {stockSnapshotCache: cache} = await import('./stockSnapshotCache');
        cache.writeSymbols('KR', [{symbol: '005930.KS', name: 'Samsung'}]);
        expect(cache.readSymbols('KR')).toEqual([{symbol: '005930', name: 'Samsung', exchange: 'KOSPI'}]);
        cache.writeMap('KR', {...map, sectors: [{...map.sectors[0], stocks: [{...map.sectors[0].stocks[0], symbol: '0001A0.KQ'}]}]});
        const stock = cache.readMap('KR')?.sectors[0].stocks[0];
        expect(stock?.symbol).toBe('0001A0');
        expect(stock?.exchange).toBe('KOSDAQ');
    });
    it('restores Korean summary with the index and drops it when the next response omits it', async () => {
        const {stockSnapshotCache: cache} = await import('./stockSnapshotCache');
        const index = {symbol: 'KS11', price: 100, change: 1, changePercent: 1, date: '2026-12-18', closes: [100]};
        const koreaSummary = {k200: null, k200Future: null, flows: null, reports: [{year: 2026, quarter: 3, count: 2492}]};
        cache.writeIndices([{...index, koreaSummary}]);
        expect(cache.readIndices()?.[0].koreaSummary).toEqual(koreaSummary);
        cache.writeIndices([index]);
        expect(cache.readIndices()?.[0].koreaSummary).toBeUndefined();
    });
    it('retains valid indices after a partial or failed response', async () => {
        const {stockSnapshotCache: cache} = await import('./stockSnapshotCache');
        const index = {symbol: '^GSPC', price: 100, change: 1, changePercent: 1, date: '2026-11-06', closes: [99, 100]};
        cache.writeIndices([index]);
        cache.writeIndices([{...index, symbol: '^IXIC'}]);
        cache.writeIndices([{...index, price: null}]);
        expect(cache.readIndices()?.map(item => item.symbol).sort()).toEqual(['GSPC', 'IXIC']);
    });
    it('clears old provider snapshots and prices after API settings change', async () => {
        const values: Record<string, string> = {};
        const storage = {
            getItem: (key: string) => values[key] ?? null,
            setItem(key: string, value: string) {
                values[key] = value;
                Object.defineProperty(this, key, {value, configurable: true, enumerable: true});
            },
            removeItem(key: string) {delete values[key]; Reflect.deleteProperty(this, key);},
        };
        vi.stubGlobal('localStorage', storage);
        const {stockSnapshotCache: cache} = await import('./stockSnapshotCache');
        cache.writeMap('US', map);
        storage.setItem('vyact:stock-prices:v3', 'old prices');
        storage.setItem('vyact-theme', 'dark');
        cache.clear();
        expect(cache.readMap('US')).toBeUndefined();
        expect(storage.getItem('vyact:stock-prices:v3')).toBeNull();
        expect(storage.getItem('vyact-theme')).toBe('dark');
    });
    it('invalidates all languages of only the saved market in memory and storage', async () => {
        const storage = {
            getItem(key: string) {return Reflect.get(this, key) ?? null;},
            setItem(key: string, value: string) {Reflect.set(this, key, value);},
            removeItem(key: string) {Reflect.deleteProperty(this, key);},
        };
        vi.stubGlobal('localStorage', storage);
        const {stockSnapshotCache: cache} = await import('./stockSnapshotCache');
        const index = {price: 100, change: 1, changePercent: 1, date: '2026-11-06', closes: [99, 100]};
        cache.writeIndices([{...index, symbol: 'KS11'}, {...index, symbol: 'ES=F', indexSymbol: 'GSPC'}]);
        cache.writeSymbols('US', [{symbol: 'AAPL', name: 'Apple'}]);
        cache.writeMap('US', map);
        for (const language of ['ko', 'en']) {
            cache.writeSymbols('KR', [{symbol: '005930', name: 'Samsung'}], language);
            cache.writeMap('KR', map, language);
        }
        cache.clearSymbols('KR');
        expect(cache.readMap('KR')).toEqual(map);
        expect(cache.readIndices()).toHaveLength(2);
        expect(cache.readSymbols('KR', 'ko')).toBeUndefined();
        cache.writeSymbols('KR', [{symbol: '005930', name: 'Samsung'}]);
        cache.clearMarket('KR');
        vi.resetModules();
        const {stockSnapshotCache: restored} = await import('./stockSnapshotCache');
        for (const snapshots of [cache, restored]) {
            expect(snapshots.readSymbols('KR')).toBeUndefined();
            expect(snapshots.readMap('KR', 'ko')).toBeUndefined();
            expect(snapshots.readMap('KR')).toBeUndefined();
            expect(snapshots.readMap('US')).toEqual(map);
            expect(snapshots.readSymbols('US')?.[0].symbol).toBe('AAPL');
            expect(snapshots.readIndices()?.map(item => item.symbol)).toEqual(['ES=F']);
        }
    });
    it('still caches in memory when browser storage is unavailable', async () => {
        vi.stubGlobal('localStorage', {getItem: () => {throw Error('blocked');}, setItem: () => {throw Error('full');}});
        const {stockSnapshotCache: cache} = await import('./stockSnapshotCache');
        cache.writeMap('US', map);
        expect(cache.readMap('US')).toEqual(map);
    });
});

it('reuses sector mappings across reloads for 24 hours alongside legacy symbols', async () => {
    const rows = [{symbol: '005930', name: 'Samsung', sectorId: 12, sectorName: '반도체', sectorNameEn: 'Chips'},
        {symbol: '000020', name: 'Legacy'}];
    const fetch = vi.fn(async () => Response.json(rows));
    vi.stubGlobal('fetch', fetch);
    const now = vi.spyOn(Date, 'now').mockReturnValue(100000000);
    try {
        const load = async () => (await import('./stockAnalysis')).stockAnalysis.symbols('KR', new AbortController().signal, 'ko');
        expect(await load()).toEqual(rows);
        vi.resetModules();
        now.mockReturnValue(100000000 + 23 * 3600000);
        expect(await load()).toEqual(rows);
        expect(fetch).toHaveBeenCalledTimes(1);
        now.mockReturnValue(100000000 + 24 * 3600000);
        await load();
        expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
        now.mockRestore();
        vi.unstubAllGlobals();
    }
});
