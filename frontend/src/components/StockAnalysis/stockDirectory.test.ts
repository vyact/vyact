
import {describe, expect, it} from 'vitest';
import {journalStocks, mergeStockListing, directorySector, directorySectors, matchesStock, withSectorMappings} from './stockDirectory';

describe('optional Korean sector metadata', () => {
    const bank = {symbol: '123456', name: 'Example', sectorId: 7, sectorName: '은행', sectorNameEn: 'Banks'};
    const legacy = {symbol: '000020', name: 'Legacy'};

    it('preserves legacy search and only matches sectors when enabled', () => {
        expect(matchesStock(legacy, 'legacy')).toBe(true);
        expect(matchesStock(bank, '은행')).toBe(false);
        expect(matchesStock(bank, '은행', true)).toBe(true);
        expect(matchesStock(bank, 'banks', true)).toBe(true);
        expect(directorySectors([legacy], 'ko')).toEqual([]);
    });

    it('groups valid mappings by ID and falls back to the available name', () => {
        expect(directorySectors([legacy, bank, {...bank, symbol: '012345'}], 'ko'))
            .toEqual([{symbol: 'KRSEC-M-7', name: '은행'}]);
        expect(directorySector(bank, 'en')?.name).toBe('Banks');
        expect(directorySector({...bank, sectorNameEn: null}, 'en')?.name).toBe('은행');
        expect(directorySector({...legacy, sectorId: 2}, 'ko')).toBeUndefined();
    });
});

it('fills missing sector memberships from the map without overriding directory data', () => {
    const member = {symbol: '000020', name: 'Map', weight: 1, price: null, change: null};
    const sectors = [{sectorId: 7, name: 'Banks', weight: 1, change: null, stocks: [member]}];
    expect(withSectorMappings([], sectors)[0].sectorId).toBe(7);
    const listing = {symbol: member.symbol, name: 'Local'};
    expect(withSectorMappings([listing], sectors)).toEqual([{...listing, sectorId: 7, sectorName: 'Banks'}]);
    const mapped = {...listing, sectorId: 8};
    expect(withSectorMappings([mapped], sectors)).toEqual([mapped]);
});

it.each(['189300', '170790'])('preserves the source sector when opening %s with incomplete listing data', symbol => {
    const stock = {symbol, name: 'Test', sectorId: 9, sectorName: '통신장비', buyDay: '2026-11-17'};
    const listing = {symbol, name: 'Listed', sectorName: null, sectorId: null};
    const detail = mergeStockListing(stock, listing);
    expect(detail.buyDay).toBe(stock.buyDay);
    expect(directorySector(detail, 'ko')).toEqual({symbol: 'KRSEC-M-9', name: '통신장비'});
});

it('searches the market for new journal entries and restores traded stocks when cleared', () => {
    const traded = {symbol: '005935', name: '삼성전자우'};
    const next = {symbol: '005930', name: '삼성전자'};
    const search = (query: string) => journalStocks([traded], [traded, next], query, false);
    expect(search('삼성전자')).toEqual([next, traded]);
    expect(search('005930')).toEqual([next]);
    expect(search(' ')).toEqual([traded]);
});
