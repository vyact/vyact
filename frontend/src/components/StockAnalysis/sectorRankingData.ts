import type {RankQuery, SectorRankRow} from '../../services/investorTrends';

export const periods = [1, 5, 20, 60] as const;
export type Metric = 'cp' | `rate${typeof periods[number]}` | 'rs200' | 'tradingValue' | 'upCnt' | 'downCnt' | 'flatCnt';
export type Sort = {key: Exclude<Metric, 'cp'>; descending: boolean};

export function sectorMemberPeriod(key: Sort['key']) {
    return periods.find(days => key === `rate${days}`) ?? 1;
}

export function sectorMemberQuery(id: number, groupDay: typeof periods[number]): RankQuery {
    return {market: 'ALL', marketCap: 'ALL', groupDay, rank: 'MCAP', sectors: [id]};
}

export function rankedSectors(rows: SectorRankRow[], {key, descending}: Sort, ids: string[] = []) {
    return rows.filter(row => !ids.length || ids.includes(String(row.sectorId))).sort((a, b) => {
        const x = a[key], y = b[key];
        if (x == null || y == null) return Number(x == null) - Number(y == null);
        return (descending ? y - x : x - y) || a.sectorId - b.sectorId;
    });
}
