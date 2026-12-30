import type {DrawingSet, DrawingSummary} from '../components/StockAnalysis/chartDrawingSet';
import {isSectorIndex, isGlobalIndicator, normalizeStockSectorMap, normalizeStockSymbol, stockSymbolCode} from '../utils/stockSymbols';
import {assertOk} from '../utils/apiError';
import {localizeStockName} from '../utils/stockDisplayName';
import {stockSnapshotCache} from './stockSnapshotCache';

const SYMBOL_DIRECTORY_CACHE_MS = 24 * 60 * 60 * 1000;

export const STOCK_ANALYSIS_PANEL_ID = 'stock-analysis';
export const STOCK_ANALYSIS_SHORTCUT_KEY = 'U';
export const STOCK_MARKETS = ['US', 'KR', 'JP', 'TW', 'HK', 'CN'] as const;
export type StockMarket = typeof STOCK_MARKETS[number];
export type PinnedMarketIndex = {market: StockMarket; symbol: string};
export type KoreanIndex = 'KOSPI200' | 'KOSDAQ150' | 'MSCI';
export interface StockSymbol {
    sectorId?: number | null; sectorName?: string | null; sectorNameEn?: string | null;
    indices?: KoreanIndex[]; symbol: string; name: string; preferred?: boolean; exchange?: 'KOSPI' | 'KOSDAQ';
}
export interface SectorStock extends StockSymbol {industry?: string | null; weight: number; change: number | null; price: number | null; regularPrice?: number | null; regularChange?: number | null; quoteTime?: string | null}
export interface MarketSector {sectorId?: number | null; stockCount?: number | null; name: string; weight: number; change: number | null; stocks: SectorStock[]}
export interface StockQuote {symbol: string; date: string; price: number | null; change: number | null; marketCap: number; session?: 'regular' | 'premarket'; regularPrice?: number | null; regularChange?: number | null; quoteTime?: string | null}
type IndexQuote = {price: number; changePercent: number};
export interface KoreaSummary {
    k200: IndexQuote | null;
    k200Future: IndexQuote | null;
    flows: Record<'foreign' | 'individual' | 'institution', number> | null;
    reports: {year: number; quarter: number; count: number}[];
}
export interface MarketIndex {koreaSummary?: KoreaSummary; nextRefreshAt?: number; stale?: boolean;symbol: string; indexSymbol?: string; indexChangePercent?: number | null; quoteTime?: number; nextRegularOpen?: number; price: number | null; change: number | null; changePercent: number | null; date: string | null; closes: number[]}
export interface MarketSectorMap {sectorIndices?: {sectorId: number; name: string}[]; layoutVersion?: string; date: string; quoteDate: string; sectors: MarketSector[]; session?: 'regular' | 'premarket' | null; quoteTime?: string | null}

export type StockInvestorGroup = 'ind' | 'for' | 'ins' | 'pen' | 'itc' | 'pef' | 'fin' | 'sur' | 'bng' | 'etc' | 'cor' | 'eor';
export interface StockInvestorTrade {
    buyVolume?: number | null;
    buyAmount?: number | null;
    sellVolume?: number | null;
    sellAmount?: number | null;
    netVolume?: number | null;
    netAmount?: number | null;
    averagePrice?: number | null;
}

export type ChartPage = {items: DailyPrice[]; hasMore: boolean; paged: boolean};
export type IndexClose = Pick<DailyPrice, 'day' | 'close'> & {upCnt?: number | null; downCnt?: number | null; flatCnt?: number | null};
export interface DailyPrice {
    day: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number | null;
    tradingValue?: number | null;
    sharesOutstanding?: number | null;
    marketCap?: number | null;
    loanBalanceVolume?: number | null;
    loanBalanceAmount?: number | null;
    changePercent?: number | null;
    investors?: Partial<Record<StockInvestorGroup, StockInvestorTrade>>;
}

const priceKeys: Record<string, keyof IndexClose | keyof DailyPrice> = {
    d: 'day', o: 'open', h: 'high', l: 'low', c: 'close', v: 'volume',
    uc: 'upCnt', dc: 'downCnt', fc: 'flatCnt', tv: 'tradingValue', so: 'sharesOutstanding',
    mc: 'marketCap', lv: 'loanBalanceVolume', la: 'loanBalanceAmount', cp: 'changePercent', i: 'investors',
};
const tradeKeys: Record<string, keyof StockInvestorTrade> = {
    bv: 'buyVolume', ba: 'buyAmount', sv: 'sellVolume', sa: 'sellAmount',
    nv: 'netVolume', na: 'netAmount', ap: 'averagePrice',
};

function expandKeys(row: object, keys: Record<string, string>) {
    return Object.fromEntries(Object.entries(row).map(([key, value]) => [keys[key] ?? key, value]));
}

function decodePrice(row: object): DailyPrice {
    const price = expandKeys(row, priceKeys);
    if (price.investors) {
        price.investors = Object.fromEntries(Object.entries(price.investors as Record<string, object>)
            .map(([group, trade]) => [group, expandKeys(trade, tradeKeys)]));
    }
    return price as DailyPrice;
}

export type InstrumentMemoDraft = {content: string};
export type StockMemoDraft = {title: string; content: string};
export type StockMemo = StockMemoDraft & {symbol: string; day: string};

async function request<T>(path: string, signal?: AbortSignal, options?: RequestInit): Promise<T> {
    const response = await fetch(`/api/stock-analysis/${path}`, {...options, signal});
    await assertOk(response);
    return response.json();
}

const drawingsPath = (symbol: string) => `drawings/${encodeURIComponent(stockSymbolCode(symbol))}`;

export async function sectorHistory(symbol: string, signal: AbortSignal, interval: 'day' | 'month') {
    const rows: DailyPrice[] = [];
    while (true) {
        const page = await stockAnalysis.chart(symbol, signal, interval === 'day' ? '1d' : '1mo', rows[0]?.day, 2000);
        rows.unshift(...page.items);
        if (!page.hasMore || !page.items.length) return rows;
    }
}

export const stockAnalysis = {
    listDrawings: (symbol: string, signal: AbortSignal) => request<DrawingSummary[]>(drawingsPath(symbol), signal, {cache: 'no-store'}),
    getDrawings: (symbol: string, id: string, signal: AbortSignal) => request<DrawingSet>(`${drawingsPath(symbol)}/${id}`, signal, {cache: 'no-store'}),
    saveDrawings: (symbol: string, data: DrawingSet, id?: string) => request<{id: string}>(id ? `${drawingsPath(symbol)}/${id}` : drawingsPath(symbol), undefined, {
        method: id ? 'PUT' : 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data),
    }),
    deleteDrawings: (symbol: string, id: string) => request<{deleted: boolean}>(`${drawingsPath(symbol)}/${id}`, undefined, {method: 'DELETE'}),
    globalIndicators: (signal: AbortSignal) => request<MarketIndex[]>('global-indicators', signal),
    pinnedIndices: (signal: AbortSignal) => request<{items: PinnedMarketIndex[] | null}>('pinned-indices', signal, {cache: 'no-store'}),
    savePinnedIndices: (items: PinnedMarketIndex[]) => request<{ok: boolean}>('pinned-indices', undefined, {
        method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({items}),
    }),
    tradingStatus: (symbol: string, signal: AbortSignal) => request<{open: boolean}>(
        `trading-status/${encodeURIComponent(stockSymbolCode(symbol))}`, signal, {cache: 'no-store'},
    ),
    groupQuotes: (symbols: string[], signal: AbortSignal) => request<StockQuote[]>('group-quotes', signal, {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({symbols: symbols.map(stockSymbolCode)}),
    }),
    instrumentMemos: (signal: AbortSignal) => request<Record<string, InstrumentMemoDraft>>('instrument-memos', signal),
    saveInstrumentMemo: (market: StockMarket, symbol: string, draft: InstrumentMemoDraft) =>
        request<InstrumentMemoDraft>(`instrument-memos/${market}/${encodeURIComponent(symbol)}`, undefined, {
            method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(draft),
        }),
    deleteInstrumentMemo: (market: StockMarket, symbol: string) =>
        request<{deleted: boolean}>(`instrument-memos/${market}/${encodeURIComponent(symbol)}`, undefined, {method: 'DELETE'}),
    memos: (symbol: string, signal: AbortSignal) => request<StockMemo[]>(`memos/${encodeURIComponent(stockSymbolCode(symbol))}`, signal),
    deleteMemo: (symbol: string, day: string) => request<{deleted: boolean}>(`memos/${encodeURIComponent(stockSymbolCode(symbol))}/${day}`, undefined, {method: 'DELETE'}),
    saveMemo: (symbol: string, day: string, draft: StockMemoDraft) => request<StockMemo>(`memos/${encodeURIComponent(stockSymbolCode(symbol))}/${day}`, undefined, {
        method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(draft),
    }),
    marketIndices: async (signal: AbortSignal, market: StockMarket = 'US') => (await request<MarketIndex[]>(`market-indices?market=${market}`, signal)).map(normalizeStockSymbol),
    sparkline: (symbol: string, signal: AbortSignal) => request<number[]>(`sparkline/${encodeURIComponent(stockSymbolCode(symbol))}`, signal),
    sparklines: (symbols: string[], signal: AbortSignal) => request<Record<string, number[]>>('sparklines', signal, {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({symbols: symbols.map(stockSymbolCode)}),
    }),
    sectorMap: async (market: StockMarket, signal: AbortSignal, language = 'en', symbols?: string) => normalizeStockSectorMap(await request<MarketSectorMap>(
        `sector-map/${market}?language=${encodeURIComponent(language)}${symbols === undefined ? '' : `&symbols=${encodeURIComponent(symbols)}`}`, signal, {cache: 'no-store'},
    )),
    async symbols(market: StockMarket, signal: AbortSignal, language = 'en'): Promise<StockSymbol[]> {
        const cached = stockSnapshotCache.readSymbols(market, language);
        if (cached && Date.now() - stockSnapshotCache.symbolsFetchedAt(market, language) < SYMBOL_DIRECTORY_CACHE_MS) return cached;
        const symbols = await request<StockSymbol[]>(`symbols/${market}?language=${encodeURIComponent(language)}`, signal);
        const rows = symbols.map(item => ({...normalizeStockSymbol(item), name: localizeStockName(item.name, language)}));
        if (rows.length) stockSnapshotCache.writeSymbols(market, rows, language);
        return rows;
    },
    chart: (symbol: string, signal: AbortSignal, interval: string, before?: string, limit?: number) => {
        const params = new URLSearchParams({interval});
        if (before) params.set('before', before);
        if (limit) params.set('limit', String(limit));
        return request<ChartPage>(`chart/${encodeURIComponent(stockSymbolCode(symbol))}?${params}`, signal, {cache: 'no-store'})
            .then(page => ({...page, items: page.items.map(decodePrice)}));
    },
    indexCloses: (symbol: string, start: string, signal: AbortSignal, breadth = false) => request<IndexClose[]>(
        `index-closes/${encodeURIComponent(symbol)}?start=${start}${breadth ? '&breadth=true' : ''}`, signal, {cache: 'no-store'}),
    prices: (symbol: string, signal: AbortSignal): Promise<DailyPrice[]> => isSectorIndex(symbol)
        ? sectorHistory(symbol, signal, 'day') : request<object[]>(
        `${isGlobalIndicator(symbol) ? 'global-indicators/prices' : 'prices'}/${encodeURIComponent(stockSymbolCode(symbol))}`, signal, {cache: 'no-store'},
    ).then(rows => rows.map(decodePrice)),
};
