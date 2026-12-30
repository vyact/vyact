import type {RankQuery, SectorRankRow} from '../../services/investorTrends';

export const periods = [1, 5, 20, 60] as const;
export type Metric = 'cp' | `rate${typeof periods[number]}` | 'rs200' | 'tradingValue' | 'upCnt' | 'downCnt' | 'flatCnt';
export type Sort = {key: Metric; descending: boolean};

export function sectorMemberQuery(id: number): RankQuery {
    return {market: 'ALL', marketCap: 'ALL', groupDay: 1, rank: 'UP_RATE', sectors: [id]};
}

export function rankedSectors(rows: SectorRankRow[], {key, descending}: Sort, ids: string[] = []) {
    return rows.filter(row => !ids.length || ids.includes(String(row.sectorId))).sort((a, b) => {
        const x = a[key], y = b[key];
        if (x == null || y == null) return Number(x == null) - Number(y == null);
        return (descending ? y - x : x - y) || a.sectorId - b.sectorId;
    });
}
