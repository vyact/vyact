import {STOCK_MARKETS, type StockMarket} from '../../services/stockAnalysis';
import {stockWatchlistKey} from '../../utils/stockSymbols';
import {STOCK_GROUP_NAME_LIMIT, STOCK_GROUP_SIZE_LIMIT, stockGroupNameKey, type StockGroup} from './useStockGroups';

export const STOCK_LIST_SHARE_MAX_BYTES = 24 * 1024;
const MAX_GROUPS = 1000;
const MAX_FAVORITES = 10000;
const SYMBOL = /^[A-Z0-9][A-Z0-9.-]{0,15}$/;

export type StockListShare = {
    market: StockMarket;
    favorites: string[];
    groups: Pick<StockGroup, 'name' | 'symbols'>[];
};

export function stockListFits(share: StockListShare) {
    return new TextEncoder().encode(JSON.stringify(share)).length <= STOCK_LIST_SHARE_MAX_BYTES;
}

function validSymbols(input: unknown, limit: number): input is string[] {
    return Array.isArray(input) && input.length <= limit &&
        input.every(symbol => typeof symbol === 'string' && SYMBOL.test(symbol));
}

export function parseStockListShare(input: unknown): StockListShare | null {
    if (!input || typeof input !== 'object') return null;
    const {market, favorites, groups} = input as Partial<StockListShare>;
    if (!market || !STOCK_MARKETS.includes(market) || !validSymbols(favorites, MAX_FAVORITES) ||
        !Array.isArray(groups) || groups.length > MAX_GROUPS || (!favorites.length && !groups.length)) return null;
    const byName = new Map<string, StockListShare['groups'][number]>();
    for (const group of groups) {
        if (!group || typeof group.name !== 'string' || !group.name.trim() || group.name.length > STOCK_GROUP_NAME_LIMIT ||
            !validSymbols(group.symbols, STOCK_GROUP_SIZE_LIMIT)) return null;
        const name = group.name.trim();
        const key = stockGroupNameKey(name);
        if (!byName.has(key)) byName.set(key, {name, symbols: [...new Set(group.symbols)]});
    }
    const share = {market, favorites: [...new Set(favorites)], groups: [...byName.values()]};
    return stockListFits(share) ? share : null;
}

export function mergeSharedStockLists(entries: string[], groups: StockGroup[], share: StockListShare, overwrite: ReadonlySet<string>) {
    const nextEntries = [...new Set([...entries, ...share.favorites.map(symbol => stockWatchlistKey(share.market, symbol))])];
    const existingNames = new Set(groups.filter(group => group.market === share.market).map(group => stockGroupNameKey(group.name)));
    const additions = share.groups.filter(group => !existingNames.has(stockGroupNameKey(group.name)));
    if (nextEntries.length > MAX_FAVORITES || groups.length + additions.length > MAX_GROUPS) return null;
    const incomingByName = new Map(share.groups.map(group => [stockGroupNameKey(group.name), group]));
    const nextGroups = groups.map(group => {
        const name = stockGroupNameKey(group.name);
        const replacement = group.market === share.market && overwrite.has(name) ? incomingByName.get(name) : undefined;
        return replacement ? {...group, symbols: replacement.symbols} : group;
    });
    for (const group of additions) nextGroups.push({...group, market: share.market, id: crypto.randomUUID()});
    return {entries: nextEntries, groups: nextGroups};
}
