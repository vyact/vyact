export const TREND_INVESTORS = ['for', 'ind', 'ins', 'pen'] as const;
export const TREND_PERIODS = [1, 3, 5, 10, 20] as const;
export const TREND_CAPS = ['ALL', 'MEGA_CAP', 'LARGE_CAP', 'MID_CAP', 'SMALL_CAP', 'MICRO_CAP'] as const;
export const DEFAULT_TREND_QUERY = {
    market: 'ALL', investor: 'FOR', marketCap: 'ALL', order: 'DESC', onlyImproved: false, groupDay: 1,
};
export type TrendQuery = typeof DEFAULT_TREND_QUERY;
export const TREND_MARKETS = ['ALL', 'KOSPI', 'KOSDAQ'];
export const TREND_ORDERS = ['DESC', 'ASC'];
export const TREND_GROUPS = TREND_INVESTORS.map(id => id.toUpperCase());
const FILTER_KEY = 'vyact.stock.investorTrends.filters.v1';

export function loadTrendFilters(): TrendQuery {
    try {
        const saved = JSON.parse(localStorage.getItem(FILTER_KEY) || '{}');
        const defaults = DEFAULT_TREND_QUERY;
        return {
            market: TREND_MARKETS.includes(saved.market) ? saved.market : defaults.market,
            marketCap: TREND_CAPS.includes(saved.marketCap) ? saved.marketCap : defaults.marketCap,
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
    stocksNo: string; name: string; nameEn?: string | null; type: string;
    sectorName?: string | null; sectorNameEn?: string | null;
    lastCp: number; beforeCp: number; marketCap: number;
} & Record<`${Investor}InvWon`, number | null> & Record<`${Investor}${'Buy' | 'Sell'}Cnt`, number>;
export type TrendResult = {startDate: string; endDate: string; trendItems: TrendRow[]; query: TrendQuery};
export type TrendSettings = {origin: string; confirmed: boolean};

async function request<T>(method: 'GET' | 'PUT' | 'POST', signal: AbortSignal, body?: {origin: string} | TrendQuery): Promise<T> {
    const route = '/api/vyvow/investor-trends';
    const response = await fetch(method === 'POST' ? route : route + '/settings', {
        method, signal, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store',
    });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
}

export const investorTrends = {
    settings: (signal: AbortSignal) => request<TrendSettings>('GET', signal),
    save: (origin: string, signal: AbortSignal) => request<TrendSettings>('PUT', signal, {origin}),
    search: async (query: TrendQuery, signal: AbortSignal): Promise<TrendResult> => ({
        ...await request<Omit<TrendResult, 'query'>>('POST', signal, query), query,
    }),
};

export function trendFile(result: TrendResult, title: string): File {
    const {startDate, endDate, query, trendItems} = result;
    const text = JSON.stringify({startDate, endDate, currency: 'KRW', query, trendItems});
    return new File([text], `${title} ${startDate} - ${endDate}.txt`, {type: 'text/plain'});
}
