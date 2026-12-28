import {createContext, useContext} from 'react';
import type {DailyPrice, StockSymbol} from '../../services/stockAnalysis';
import type {StockDetailTab} from './StockDetailTabs';

export type StockDetail = StockSymbol & {snapshot?: DailyPrice[]; chartWindow?: {start: string; end: string}; buyDay?: string; sellDay?: string; targetDay?: string; targetPrice?: number; trade?: boolean};
export const StockDirectoryContext = createContext<ReadonlyMap<string, StockSymbol>>(new Map());
export const StockDetailContext = createContext<((stock: StockDetail, tab?: StockDetailTab) => void) | null>(null);

export function useOpenStockDetail() {
    const open = useContext(StockDetailContext);
    if (!open) throw new Error('StockDetailContext is required');
    return open;
}
