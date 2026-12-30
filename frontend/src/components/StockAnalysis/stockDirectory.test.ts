
import {describe, expect, it} from 'vitest';
import {directorySector, directorySectors, matchesStock} from './stockDirectory';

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
