import {stockRequest} from './vyvowStock';

export const TREND_INVESTORS = ['for', 'ind', 'ins', 'itc', 'pen'] as const;
export const TREND_PERIODS = [1, 3, 5, 10, 20] as const;
export const TREND_CAPS = ['ALL', 'MEGA_CAP', 'LARGE_CAP', 'MID_CAP', 'SMALL_CAP', 'MICRO_CAP'] as const;
export const DEFAULT_TREND_QUERY = {
    market: 'ALL', sectors: [] as number[], investor: 'FOR', marketCap: 'ALL', order: 'DESC', onlyImproved: false, groupDay: 1,
};
export const VOLUME_PERIODS = [5, 10, 20, 60] as const;
export const DEFAULT_VOLUME_PERIOD = 20;
export const MA_PERIODS = [5, 10, 20, 30, 60];
export type TrendQuery = typeof DEFAULT_TREND_QUERY & {
    maPeriod?: number; maMinPct?: number; maMaxPct?: number;
};

export function maBounds(percent?: number) {
    return {maMinPct: percent === undefined ? undefined : -percent, maMaxPct: percent};
}

export function validMaRange({maPeriod, maMinPct, maMaxPct}: TrendQuery) {
    return maPeriod === undefined || (MA_PERIODS.includes(maPeriod)
        && maMaxPct !== undefined && Number.isFinite(maMaxPct) && maMaxPct > 0
        && maMaxPct <= 100 && maMinPct === -maMaxPct);
}
export const TREND_MARKETS = ['ALL', 'KOSPI', 'KOSDAQ'];
export const TREND_ORDERS = ['DESC', 'ASC'];
export const TREND_GROUPS = TREND_INVESTORS.map(id => id.toUpperCase());
const FILTER_KEY = 'vyact.stock.investorTrends.filters.v1';

export function loadTrendFilters(): TrendQuery {
    try {
        const saved = JSON.parse(localStorage.getItem(FILTER_KEY) || '{}');
        const defaults = DEFAULT_TREND_QUERY;
        const {maPeriod, maMinPct, maMaxPct} = saved;
        return {
            ...(maPeriod !== undefined && validMaRange(saved) ? {maPeriod, maMinPct, maMaxPct} : {}),
            market: TREND_MARKETS.includes(saved.market) ? saved.market : defaults.market,
            marketCap: TREND_CAPS.includes(saved.marketCap) ? saved.marketCap : defaults.marketCap,
            sectors: Array.isArray(saved.sectors) && saved.sectors.every(Number.isSafeInteger) && saved.sectors.length <= 500
                ? saved.sectors : defaults.sectors,
            investor: TREND_GROUPS.includes(saved.investor) ? saved.investor : defaults.investor,
            order: TREND_ORDERS.includes(saved.order) ? saved.order : defaults.order,
            groupDay: TREND_PERIODS.includes(saved.groupDay) ? saved.groupDay : defaults.groupDay,
            onlyImproved: saved.onlyImproved === true,
        };
    } catch { return DEFAULT_TREND_QUERY; }
}

export function saveTrendFilters(filters: TrendQuery) {
    try { localStorage.setItem(FILTER_KEY, JSON.stringify(filters)); } catch { /* Keep session state. */ }
}

type Investor = typeof TREND_INVESTORS[number];
export type TrendRow = {
    pubDate?: string | null; days?: number;
    ttVol?: number | null;
    stocksNo: string; name: string; nameEn?: string | null; type: string;
    sectorName?: string | null; sectorNameEn?: string | null;
    lastCp: number; beforeCp: number; marketCap: number; rs200?: number | null;
} & Partial<Record<`avg${typeof VOLUME_PERIODS[number]}V`, number | null>> & Record<`${Investor}InvWon`, number | null> & Record<`${Investor}${'Buy' | 'Sell'}Cnt`, number>;
export function volumeRatio(row: Partial<TrendRow>, period: number) {
    const days = VOLUME_PERIODS.find(value => value === period) ?? DEFAULT_VOLUME_PERIOD;
    const average = row[`avg${days}V`];
    return row.ttVol != null && average != null && average > 0 ? row.ttVol * 100 / average : null;
}

export const RANK_OPTIONS = ['MCAP', 'UP_RATE', 'DOWN_RATE', 'GO_PUB'] as const;
export type RankQuery = Pick<TrendQuery, 'market' | 'marketCap' | 'groupDay' | 'sectors'> & {rank: string};
export type SectorOption = {id: number; name: string; nameEn?: string | null};
export type TrendResult = {sectors?: SectorOption[]; startDate: string; endDate: string; trendItems: TrendRow[]; query: TrendQuery | RankQuery};

export type SectorRankRow = {
    sectorId: number; name: string; nameEn?: string | null; day: string; cp: number;
    rate1: number; rate5: number | null; rate20: number | null; rate60: number | null;
    tradingValue: number | null; rs200: number | null; upCnt: number; downCnt: number; flatCnt: number;
};

export const investorTrends = {
    sectorRanks: (weight: 'MARKET_CAP' | 'EQUAL', signal: AbortSignal) =>
        stockRequest<SectorRankRow[]>(`stock/sector-ranks?weight=${weight}`, 'GET', signal),
    rankings: async (query: RankQuery, signal: AbortSignal) => {
        const {rankItems, sectors, startDate, endDate} = await stockRequest<{
            rankItems: TrendRow[]; sectors: SectorOption[]; startDate: string; endDate: string;
        }>('stock/rank', 'POST', signal, query);
        return {trendItems: rankItems, sectors, startDate, endDate, query};
    },
    search: async (query: TrendQuery, signal: AbortSignal): Promise<TrendResult & {sectors: SectorOption[]}> => ({
        ...await stockRequest<Omit<TrendResult, 'query'> & {sectors: SectorOption[]}>('investor-trends', 'POST', signal, query), query,
    }),
};

export function selectedTrendContext(result: TrendResult, symbols: string[]) {
    const {startDate, endDate, query, trendItems} = result;
    const selected = new Set(symbols);
    const items = trendItems.flatMap((row, index) =>
        selected.has(row.stocksNo) ? [{...row, rankPosition: index + 1}] : []);
    return items.length ? {startDate, endDate, query, items} : undefined;
}
