export const TREND_INVESTORS = ['for', 'ind', 'ins', 'pen'] as const;
export const TREND_PERIODS = [1, 3, 5, 10, 20] as const;
export const TREND_CAPS = ['ALL', 'MEGA_CAP', 'LARGE_CAP', 'MID_CAP', 'SMALL_CAP', 'MICRO_CAP'] as const;
export const DEFAULT_TREND_QUERY = {
    market: 'ALL', investor: 'FOR', marketCap: 'ALL', order: 'DESC', onlyImproved: false, groupDay: 1,
};
export type TrendQuery = typeof DEFAULT_TREND_QUERY;
type Investor = typeof TREND_INVESTORS[number];
export type TrendRow = {
    stocksNo: string; name: string; nameEn?: string | null; type: string;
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
