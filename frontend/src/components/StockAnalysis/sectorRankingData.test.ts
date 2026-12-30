import {expect, it} from 'vitest';
import {sectorMemberQuery, rankedSectors} from './sectorRankingData';

const base = {name: 'A', day: '2026-12-29', cp: 1000, rate1: 0, rate5: 0, rate20: 0, rate60: 0,
    tradingValue: 0, rs200: null, upCnt: 0, downCnt: 0, flatCnt: 0};

it('keeps missing history last, preserves zero and leaves input untouched', () => {
    const rows = [null, -1, 0, 3].map((rs200, sectorId) => ({...base, rs200, sectorId}));
    const sorted = (descending: boolean) => rankedSectors(rows, {key: 'rs200', descending}).map(row => row.rs200);
    expect(sorted(true)).toEqual([3, 0, -1, null]);
    expect(sorted(false)).toEqual([-1, 0, 3, null]);
    expect(rows[0].rs200).toBeNull();
});

it('ranks only selected sectors and restores the full list when cleared', () => {
    const rows = [1, 2, 3].map(sectorId => ({...base, sectorId, rate1: sectorId}));
    const sort = {key: 'rate1', descending: true} as const;
    expect(rankedSectors(rows, sort, ['1', '3']).map(row => row.sectorId)).toEqual([3, 1]);
    expect(rankedSectors(rows, sort, []).map(row => row.sectorId)).toEqual([3, 2, 1]);
});

it('requests one-day gainers across all markets and caps for the expanded sector', () => {
    expect(sectorMemberQuery(7)).toEqual({market: 'ALL', marketCap: 'ALL', groupDay: 1, rank: 'UP_RATE', sectors: [7]});
});
