import type {MarketSector, StockSymbol} from '../../services/stockAnalysis';
import type {RankQuery, SectorRankRow, TrendRow} from '../../services/investorTrends';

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

export function rankedSectorGroups(rows: SectorRankRow[], stocks: StockSymbol[], locale: string) {
    const members = new Map<number, string[]>();
    for (const {sectorId, symbol} of stocks) {
        if (sectorId == null) continue;
        const symbols = members.get(sectorId);
        if (symbols) symbols.push(symbol);
        else members.set(sectorId, [symbol]);
    }
    return rows.map(row => ({
        id: String(row.sectorId), market: 'KR' as const,
        name: sectorRankName(row, locale), symbols: members.get(row.sectorId) ?? [],
    }));
}

export function sectorRankName(row: SectorRankRow, locale: string) {
    return locale.startsWith('ko') ? row.name : row.nameEn || row.name;
}

export function sectorSearchStocks(directory: StockSymbol[], rows: SectorRankRow[], sectors: MarketSector[]) {
    const ids = new Set(rows.map(row => row.sectorId));
    const byName = new Map(rows.flatMap(row => [row.name, row.nameEn].flatMap(name =>
        name ? [[name, row.sectorId] as const] : [])));
    const stocks = new Map<string, StockSymbol>();
    for (const sector of sectors) {
        const sectorId = sector.sectorId ?? byName.get(sector.name);
        if (!sectorId || !ids.has(sectorId)) continue;
        for (const stock of sector.stocks) stocks.set(stock.symbol, {...stock, sectorId});
    }
    for (const stock of directory) {
        const sectorId = stock.sectorId ?? stocks.get(stock.symbol)?.sectorId;
        if (sectorId && ids.has(sectorId)) stocks.set(stock.symbol, {...stock, sectorId});
    }
    return [...stocks.values()].sort((a, b) => a.symbol.localeCompare(b.symbol));
}

export function sectorMemberStocks(rows: Pick<TrendRow, 'stocksNo' | 'name' | 'nameEn' | 'type'>[],
    directory: StockSymbol[], id: number, sectorName: string, language: string): StockSymbol[] {
    if (!rows.length) return directory.filter(stock => stock.sectorId === id);
    const listings = new Map(directory.map(stock => [stock.symbol, stock]));
    return rows.map(row => {
        const listing = listings.get(row.stocksNo);
        return {
            ...listing, symbol: row.stocksNo, sectorId: id, sectorName,
            name: language.startsWith('ko') ? row.name : row.nameEn || row.name,
            exchange: row.type === 'KOSPI' || row.type === 'KOSDAQ' ? row.type : listing?.exchange,
        };
    });
}
