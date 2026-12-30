import {sectorIndexSymbol} from '../../utils/stockSymbols';
import type {StockMarket, StockSymbol} from '../../services/stockAnalysis';
import {MARKET_INDEX_LABELS} from './marketIndexLabels';

export function withMarketIndices(market: StockMarket, symbols: StockSymbol[], translate: (key: string) => string): StockSymbol[] {
    const indices = MARKET_INDEX_LABELS[market].map(({symbol, key}) => ({symbol, name: translate(key)}));
    return [...new Map([...indices, ...symbols].map(item => [item.symbol, item])).values()];
}

export function directorySector(stock: StockSymbol, language: string): StockSymbol | undefined {
    const {sectorId, sectorName, sectorNameEn} = stock;
    const name = language.startsWith('ko') ? sectorName || sectorNameEn : sectorNameEn || sectorName;
    if (!sectorId || !name) return;
    return {symbol: sectorIndexSymbol(sectorId), name};
}

export function directorySectors(stocks: StockSymbol[], language: string) {
    const sectors = new Map<string, StockSymbol>();
    for (const stock of stocks) {
        const sector = directorySector(stock, language);
        if (sector) sectors.set(sector.symbol, sector);
    }
    return [...sectors.values()].sort((a, b) => a.name.localeCompare(b.name, language));
}

export function matchesStock(stock: StockSymbol, query: string, includeSector = false) {
    const term = query.trim().toLowerCase();
    if (!term || `${stock.symbol} ${stock.name}`.toLowerCase().includes(term)) return true;
    return includeSector && !!stock.sectorId && [stock.sectorName, stock.sectorNameEn].some(name => name?.toLowerCase().includes(term));
}
