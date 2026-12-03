import type {MarketSector, StockQuote, StockSymbol} from '../../services/stockAnalysis';
import type {StockGroup} from './useStockGroups';

export function buildGroupSectors(groups: StockGroup[], quotes: StockQuote[], directory: StockSymbol[]): MarketSector[] {
    const names = new Map(directory.map(item => [item.symbol, item.name]));
    const bySymbol = new Map(quotes.map(quote => [quote.symbol, quote]));
    return groups.flatMap(group => {
        const smallestMarketCap = group.symbols.reduce((smallest, symbol) => {
            const marketCap = bySymbol.get(symbol)?.marketCap ?? 0;
            return Number.isFinite(marketCap) && marketCap > 0 ? Math.min(smallest, marketCap) : smallest;
        }, Infinity);
        const fallbackWeight = Number.isFinite(smallestMarketCap) ? smallestMarketCap : 1;
        const stocks = group.symbols.map(symbol => {
            const quote = bySymbol.get(symbol);
            const marketCap = quote?.marketCap ?? 0;
            return {symbol, name: names.get(symbol) ?? symbol,
                weight: Number.isFinite(marketCap) && marketCap > 0 ? marketCap : fallbackWeight,
                price: quote?.price ?? null, change: quote?.change ?? null,
                regularPrice: quote?.regularPrice, regularChange: quote?.regularChange, quoteTime: quote?.quoteTime};
        });
        const weight = stocks.reduce((sum, stock) => sum + stock.weight, 0);
        const quoted = stocks.filter(stock => stock.change != null);
        const quotedWeight = quoted.reduce((sum, stock) => sum + stock.weight, 0);
        return weight ? [{name: group.name, weight, stocks, change: quotedWeight ? quoted.reduce((sum, stock) => sum + stock.weight * stock.change!, 0) / quotedWeight : null}] : [];
    });
}
