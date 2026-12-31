import {sectorIndexSymbol} from '../../utils/stockSymbols';
import type {MarketSector, StockMarket, StockSymbol} from '../../services/stockAnalysis';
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

export function withSectorMappings(stocks: StockSymbol[], sectors: MarketSector[]): StockSymbol[] {
    const listings = new Map(stocks.map(stock => [stock.symbol, stock]));
    for (const {sectorId, name, stocks: members} of sectors) {
        if (!sectorId) continue;
        for (const member of members) {
            const listing = listings.get(member.symbol);
            if (listing?.sectorId) continue;
            listings.set(member.symbol, {...(listing ?? member), sectorId, sectorName: name});
        }
    }
    return [...listings.values()];
}

export function mergeStockListing<T extends StockSymbol>(stock: T, listing?: StockSymbol): T {
    if (!listing) return stock;
    const merged = {...stock, ...listing};
    if (stock.sectorId && (stock.sectorName || stock.sectorNameEn)) {
        return {...merged, sectorId: stock.sectorId, sectorName: stock.sectorName, sectorNameEn: stock.sectorNameEn};
    }
    return merged;
}

export function journalStocks(traded: StockSymbol[], directory: StockSymbol[], query: string, includeSector: boolean) {
    const term = query.trim().toLowerCase();
    if (!term) return traded;
    const exact = (item: StockSymbol) => item.symbol.toLowerCase() === term || item.name.toLowerCase() === term;
    const listed = new Set(directory.map(stock => stock.symbol));
    return [...directory, ...traded.filter(stock => !listed.has(stock.symbol))]
        .filter(item => matchesStock(item, term, includeSector))
        .sort((a, b) => Number(exact(b)) - Number(exact(a)));
}
