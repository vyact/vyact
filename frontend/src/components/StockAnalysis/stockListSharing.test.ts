import {describe, expect, it} from 'vitest';
import {mergeSharedStockLists, parseStockListShare} from './stockListSharing';
import type {StockGroup} from './useStockGroups';

describe('shared stock lists', () => {
    const share = {
        market: 'US' as const,
        favorites: ['AAPL', 'MSFT'],
        groups: [{name: 'chips', symbols: ['NVDA']}, {name: 'Software', symbols: ['MSFT']}],
    };
    const groups: StockGroup[] = [
        {id: 'us-chips', market: 'US', name: 'Chips', symbols: ['AMD']},
        {id: 'kr-chips', market: 'KR', name: 'Chips', symbols: ['005930']},
    ];

    it('keeps existing favorites and skips same-name groups by default', () => {
        const result = mergeSharedStockLists(['US:AAPL', 'KR:005930'], groups, share, new Set());
        expect(result?.entries).toEqual(['US:AAPL', 'KR:005930', 'US:MSFT']);
        expect(result?.groups).toEqual([...groups, {id: expect.any(String), market: 'US', ...share.groups[1]}]);
    });

    it('replaces only the selected group in the shared market and keeps its id', () => {
        const result = mergeSharedStockLists([], groups, share, new Set(['chips']));
        expect(result?.groups.slice(0, 2)).toEqual([{...groups[0], symbols: ['NVDA']}, groups[1]]);
    });

    it('rejects invalid snapshots and removes duplicate names and symbols', () => {
        expect(parseStockListShare({...share, market: 'other'})).toBeNull();
        expect(parseStockListShare({...share, favorites: ['invalid code']})).toBeNull();
        expect(parseStockListShare({
            ...share,
            favorites: ['AAPL', 'AAPL'],
            groups: [...share.groups, {name: ' Chips ', symbols: ['AMD']}],
        })).toEqual({...share, favorites: ['AAPL']});
    });
});
