import type {MarketSectorMap} from '../services/stockAnalysis';

export const MARKET_INDEX_CODES = ['KS11', 'KQ11', 'GSPC', 'IXIC', 'RUT', 'N225', 'TWII', 'HSI', '000001.SS', '399001.SZ'] as const;

export function isMarketIndexSymbol(symbol: string): boolean {
    return MARKET_INDEX_CODES.some(code => code === stockSymbolCode(symbol));
}

const KOREAN_YAHOO_SYMBOL = /^([0-9][A-Z0-9]{5})\.(KS|KQ)$/;

export function stockSymbolCode(symbol: string): string {
    const code = symbol.replace(/^\^/, '');
    return MARKET_INDEX_CODES.some(index => index === code) ? code : symbol.replace(KOREAN_YAHOO_SYMBOL, '$1');
}

export function normalizeStockSymbol<T extends {symbol: string}>(stock: T): T {
    const match = KOREAN_YAHOO_SYMBOL.exec(stock.symbol);
    return {...stock, symbol: stockSymbolCode(stock.symbol),
        ...(match ? {exchange: match[2] === 'KS' ? 'KOSPI' : 'KOSDAQ'} : {})};
}

export function normalizeStockSectorMap(snapshot: MarketSectorMap): MarketSectorMap {
    return {...snapshot, sectors: snapshot.sectors.map(sector => ({...sector, stocks: sector.stocks.map(normalizeStockSymbol)}))};
}

export function stockWatchlistKey(market: string, symbol: string): string {
    return `${market}:${market === 'KR' ? stockSymbolCode(symbol) : symbol}`;
}

export const GLOBAL_INDICATOR_SYMBOLS = ['ACWI', '^VIX', 'HYG', 'BTC-USD', 'DX-Y.NYB', '^TNX', 'CL=F', 'HG=F', 'GC=F'] as const;
export function isGlobalIndicator(symbol: string): boolean {
    return GLOBAL_INDICATOR_SYMBOLS.some(item => item === symbol);
}

export const SECTOR_WEIGHTS = [{key: 'M', label: 'capWeighted'}, {key: 'E', label: 'equalWeighted'}] as const;
export type SectorWeight = typeof SECTOR_WEIGHTS[number]['key'];

export function sectorIndexSymbol(id: number, weight: SectorWeight = 'M') {
    return `KRSEC-${weight}-${id}`;
}

export function parseSectorIndex(symbol: string) {
    const match = /^KRSEC-([ME])-([1-9][0-9]{0,7})$/.exec(symbol);
    return match ? {id: Number(match[2]), weight: match[1] as SectorWeight} : undefined;
}

export function isSectorIndex(symbol: string) {
    return !!parseSectorIndex(symbol);
}

export function supportsStockFinancials(symbol: string): boolean {
    return !isSectorIndex(symbol) && !isMarketIndexSymbol(symbol) && !isGlobalIndicator(symbol);
}

export const GLOBAL_INDICATOR_KEYS = {
    ACWI: 'globalEquity', '^VIX': 'vix', 'BTC-USD': 'bitcoin',
    'DX-Y.NYB': 'dollar', '^TNX': 'treasury', HYG: 'highYield',
    'CL=F': 'oil', 'HG=F': 'copper', 'GC=F': 'gold',
} as const satisfies Record<typeof GLOBAL_INDICATOR_SYMBOLS[number], string>;

export const stockCurrencies = {US: 'USD', KR: 'KRW', JP: 'JPY', TW: 'TWD', HK: 'HKD', CN: 'CNY'} as const;
