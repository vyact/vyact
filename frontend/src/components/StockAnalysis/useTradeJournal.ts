import useCachedStockPreferences from './useCachedStockPreferences';
import {useEffect, useMemo, useState} from 'react';
import {manualTrade, valuation, type Position, type TradeMode} from '../../services/manualTrade';
import {VYVOW_TOKEN_CHANGED} from '../../services/vyvow';
import {stockWatchlistKey} from '../../utils/stockSymbols';

export interface TradeLeg {
    date: string;
    price: number;
    quantity: number;
}

export interface DirectEntry extends TradeLeg {
    sales?: TradeLeg[];
    id: string;
    key: string;
    source: 'direct';
    side: 'BUY' | 'SELL';
}

export interface PositionEntry {
    gain: number;
    fee: number;
    id: string;
    key: string;
    source: TradeMode;
    date: string;
    position: Position;
}

export type Entry = DirectEntry | PositionEntry;

export async function loadPositions(source: TradeMode, signal: AbortSignal): Promise<PositionEntry[]> {
    const portfolio = await manualTrade.portfolio(signal, source, '', true);
    const accounts = new Map(portfolio.accounts.map(account => [account.id, account]));
    const positions = new Map<number, PositionEntry>();
    for (const strategy of portfolio.strategies) {
        const account = accounts.get(strategy.brokerageApiId);
        for (const position of strategy.positions) {
            if (!(position.buyTtVol > 0 || position.sellTtVol > 0)) continue;
            const date = (position.sellTtVol > 0 && (position.endSellDate || position.startSellDate))
                || position.endBuyDate || position.startBuyDate || position.buyDate || '';
            const {profit: gain, fee} = valuation(position, account);
            positions.set(position.id, {
                gain, fee,
                id: source + ':' + position.id, key: stockWatchlistKey('KR', position.stocksNo),
                date: date.replace('T', ' ').slice(0, 19), source, position,
            });
        }
    }
    return [...positions.values()];
}

const storageKey = 'vyact.stock.tradeJournal.v1';
function normalizeDirect(rows: unknown): DirectEntry[] {
    return Array.isArray(rows) ? rows.filter(row => row?.source === 'direct' && typeof row.date === 'string') : [];
}

export function latestTradeDate(row: Entry) {
    return row.source === 'direct' ? (row.sales ?? []).reduce((date, sale) => sale.date > date ? sale.date : date, row.date) : row.date;
}

export function saleSummary(buy: TradeLeg, sales: TradeLeg[]) {
    const sold = sales.reduce((sum, sale) => sum + sale.quantity, 0);
    const proceeds = sales.reduce((sum, sale) => sum + sale.price * sale.quantity, 0);
    return {remaining: Number((buy.quantity - sold).toFixed(8)), proceeds, realized: proceeds - sold * buy.price};
}

export function useTradeJournal(enabled: boolean, visible: boolean) {
    const {items: direct, setItems: save, failed, retry: retrySave, loaded} =
        useCachedStockPreferences('trade-journal', storageKey, normalizeDirect);
    const [positions, setPositions] = useState<PositionEntry[]>([]);
    const [syncError, setSyncError] = useState(false);
    const [loading, setLoading] = useState(false);
    const [version, setVersion] = useState(0);
    useEffect(() => {
        function reset() {
            setPositions([]);
            setVersion(value => value + 1);
        }
        window.addEventListener(VYVOW_TOKEN_CHANGED, reset);
        return () => window.removeEventListener(VYVOW_TOKEN_CHANGED, reset);
    }, []);
    useEffect(() => {
        if (!enabled) { setPositions([]); return; }

        const controller = new AbortController();
        const {signal} = controller;
        setLoading(true);
        setSyncError(false);
        Promise.allSettled([loadPositions('manual', signal), loadPositions('quarterly', signal)]).then(results => {
            if (signal.aborted) return;
            setLoading(false);
            setSyncError(results.some(r => r.status === 'rejected'));
            setPositions(results.flatMap(r => r.status === 'fulfilled' ? r.value : []));
        });
        if (!visible) return () => controller.abort();
        const timer = window.setTimeout(() => setVersion(value => value + 1), 60000);
        return () => {controller.abort(); window.clearTimeout(timer);};
    }, [enabled, visible, version]);
    const entries = useMemo(() => {
        const grouped = new Map<string, Entry[]>();
        for (const row of [...direct, ...(enabled ? positions : [])].sort((a, b) => latestTradeDate(b).localeCompare(latestTradeDate(a)))) {
            if (!grouped.has(row.key)) grouped.set(row.key, []);
            grouped.get(row.key)!.push(row);
        }
        return grouped;
    }, [direct, positions, enabled]);
    return {entries, save, failed, retrySave, loading: (!loaded && !failed) || (enabled && loading), syncError: enabled && syncError,
        retry: () => setVersion(value => value + 1)};
}

export function tradeTotals(rows: Entry[]) {
    const totals = {BUY: 0, SELL: 0};
    for (const row of rows) {
        if (row.source === 'direct') {
            totals[row.side] += row.price * row.quantity;
            totals.SELL += saleSummary(row, row.sales ?? []).proceeds;
        } else {
            totals.BUY += row.position.buyTtP || 0;
            totals.SELL += row.position.sellTtP || 0;
        }
    }
    return totals;
}

export function journalGain(rows: Entry[], price?: number | null) {
    let gain = 0;
    let quantity = 0;
    for (const row of rows) {
        if (row.source === 'direct') {
            const {remaining, proceeds} = saleSummary(row, row.sales ?? []);
            const sign = row.side === 'BUY' ? 1 : -1;
            quantity += sign * remaining;
            gain += proceeds - sign * row.quantity * row.price;
        } else {
            gain += row.gain;
        }
    }
    if (Math.abs(quantity) < 1e-9) return gain;
    if (quantity < 0 || !price) return null;
    return gain + quantity * price;
}
