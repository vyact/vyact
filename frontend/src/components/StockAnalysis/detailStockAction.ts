import type {StockSymbol} from '../../services/stockAnalysis';

export type DetailStockAction = {name: string; select: () => void; add?: () => void};

export function detailStockAction(stock: StockSymbol, selected: string[], apply: (ids: string[]) => void): DetailStockAction | undefined {
    const included = selected.includes(stock.symbol);
    if (included && selected.length === 1) return undefined;
    return {
        name: stock.name,
        select: () => apply([stock.symbol]),
        add: selected.length && !included ? () => apply([...selected, stock.symbol]) : undefined,
    };
}
