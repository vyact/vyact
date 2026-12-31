import type {StockMarket} from '../../services/stockAnalysis';
import {assertOk} from '../../utils/apiError';
import {useEffect, useMemo, useRef, useState} from 'react';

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

const endpoint = '/api/stock-analysis/trade-journal';

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const response = await fetch(endpoint + path, {cache: 'no-store', ...options});
    await assertOk(response);
    return response.json();
}

function useDirectEntries() {
    const [items, setItems] = useState<DirectEntry[]>([]);
    const [loaded, setLoaded] = useState(false);
    const [failed, setFailed] = useState(false);
    const [version, setVersion] = useState(0);
    const pending = useRef<DirectEntry[] | null>(null);
    const writes = useRef(Promise.resolve());
    const current = useRef<DirectEntry[]>([]);

    useEffect(() => {
        const controller = new AbortController();
        const {signal} = controller;
        async function read() {
            const {items} = await request<{items: DirectEntry[] | null}>('', {signal});
            if (signal.aborted) return;
            current.current = items ?? [];
            setItems(current.current);
            setLoaded(true);
            setFailed(false);
        }
        void read().catch(() => {if (!signal.aborted) setFailed(true);});
        return () => controller.abort();
    }, [version]);

    function save(change: (rows: DirectEntry[]) => DirectEntry[]) {
        const next = change(current.current);
        current.current = next;
        pending.current = next;
        writes.current = writes.current.then(async () => {
            await request('', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({items: next})});
            const result = await request<{items: DirectEntry[] | null}>('');
            if (!result.items) throw new Error('Missing journal after save');
            if (pending.current === next) {
                pending.current = null;
                current.current = result.items;
                setItems(result.items);
                setFailed(false);
            }
        }).catch(() => {if (pending.current === next) setFailed(true);});
    }
    return {items, loaded, failed, save, retrySave: () => {
        if (pending.current) save(rows => rows);
        else setVersion(value => value + 1);
    }};
}

export function latestTradeDate(row: DirectEntry) {
    return (row.sales ?? []).reduce((date, sale) => sale.date > date ? sale.date : date, row.date);
}

export function saleSummary(buy: TradeLeg, sales: TradeLeg[]) {
    const sold = sales.reduce((sum, sale) => sum + sale.quantity, 0);
    const proceeds = sales.reduce((sum, sale) => sum + sale.price * sale.quantity, 0);
    return {remaining: Number((buy.quantity - sold).toFixed(8)), proceeds, realized: proceeds - sold * buy.price};
}

export interface JournalFees {buy: number; sell: number; tax: number}
const zeroFees: JournalFees = {buy: 0, sell: 0, tax: 0};
const saleRate = (fees: JournalFees) => (fees.sell + fees.tax) / 100;

// Apply the journal's per-fill precision to each charge before summing.
export function settlementDigits(currency: string) {
    return ['KRW', 'JPY', 'TWD'].includes(currency) ? 0 : 2;
}

export function settlementMoney(money: Intl.NumberFormat) {
    const {locale, currency = 'USD'} = money.resolvedOptions();
    const digits = settlementDigits(currency);
    return new Intl.NumberFormat(locale, {style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits});
}

function truncateCost(value: number, currency: string) {
    const scale = 10 ** settlementDigits(currency);
    // Remove floating point noise at exact minor-unit boundaries.
    return Math.trunc(Number((value * scale).toPrecision(15))) / scale;
}

export function tradeCharges(amount: number, side: DirectEntry['side'], rates: JournalFees, currency: string) {
    const commission = truncateCost(amount * (side === 'BUY' ? rates.buy : rates.sell) / 100, currency);
    const tax = side === 'SELL' ? truncateCost(amount * rates.tax / 100, currency) : 0;
    return {commission, tax, total: commission + tax};
}

function breakEvenPrice(outstanding: number, remaining: number, fees: JournalFees, currency: string) {
    if (remaining <= 0) return null;
    if (outstanding <= 0) return 0;
    // Refine the continuous estimate using the same charges as a closing sale.
    let gross = outstanding / (1 - saleRate(fees));
    for (let i = 0; i < 32; i++) {
        const next = outstanding + tradeCharges(gross, 'SELL', fees, currency).total;
        if (next === gross) break;
        gross = next;
    }
    return gross / remaining;
}

export function directCosts(buy: TradeLeg, sales: TradeLeg[], fees: JournalFees, currency = 'USD') {
    const {remaining, proceeds, realized} = saleSummary(buy, sales);
    const cost = buy.price * buy.quantity;
    const purchaseFee = tradeCharges(cost, 'BUY', fees, currency).total;
    const saleFee = sales.reduce((sum, sale) =>
        sum + tradeCharges(sale.price * sale.quantity, 'SELL', fees, currency).total, 0);
    const allocatedFee = remaining > 0 && buy.quantity > 0
        ? truncateCost(purchaseFee * (buy.quantity - remaining) / buy.quantity, currency)
        : purchaseFee;
    const outstanding = cost + purchaseFee - (proceeds - saleFee);
    return {
        remaining, charges: purchaseFee + saleFee,
        realized: realized - saleFee - allocatedFee,
        breakEven: breakEvenPrice(outstanding, remaining, fees, currency),
    };
}

function useJournalFees(market: StockMarket) {
    const [saved, setSaved] = useState<{market: StockMarket; rates: JournalFees}>();
    const [failed, setFailed] = useState(false);
    const [version, setVersion] = useState(0);
    const [saving, setSaving] = useState(false);
    const path = '/fees/' + market;
    const active = useRef(0);
    useEffect(() => {
        const id = ++active.current;
        setFailed(false);
        setSaving(false);
        request<{items: JournalFees | null}>(path).then(({items}) => {
            if (active.current === id) setSaved({market, rates: items ?? zeroFees});
        }).catch(() => {if (active.current === id) setFailed(true);});
        return () => {active.current++;};
    }, [market, path, version]);

    async function update(rates: JournalFees) {
        const id = active.current;
        setSaving(true);
        try {
            await request(path, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({items: rates})});
            const {items} = await request<{items: JournalFees}>(path);
            if (id === active.current) {
                setSaved({market, rates: items});
                setFailed(false);
            }
        } catch {
            if (id === active.current) setFailed(true);
        } finally {
            if (id === active.current) setSaving(false);
        }
    }
    return {rates: saved?.market === market ? saved.rates : undefined, failed, saving, update,
        retry: () => setVersion(value => value + 1)};
}

export function useTradeJournal(market: StockMarket) {
    const fees = useJournalFees(market);
    const {items: direct, save, failed, retrySave, loaded} = useDirectEntries();
    const entries = useMemo(() => {
        const grouped = new Map<string, DirectEntry[]>();
        for (const row of [...direct].sort((a, b) => latestTradeDate(b).localeCompare(latestTradeDate(a)))) {
            if (!grouped.has(row.key)) grouped.set(row.key, []);
            grouped.get(row.key)!.push(row);
        }
        return grouped;
    }, [direct]);
    return {entries, fees, save, loaded, failed, retrySave, loading: !loaded && !failed};
}

export function tradeTotals(rows: DirectEntry[]) {
    const totals = {BUY: 0, SELL: 0};
    for (const row of rows) {
        totals[row.side] += row.price * row.quantity;
        totals.SELL += saleSummary(row, row.sales ?? []).proceeds;
    }
    return totals;
}

export function journalGain(rows: DirectEntry[], price?: number | null, fees: JournalFees = zeroFees, currency = 'USD') {
    let gain = 0;
    let quantity = 0;
    for (const row of rows) {
        const {remaining, proceeds} = saleSummary(row, row.sales ?? []);
        const sign = row.side === 'BUY' ? 1 : -1;
        quantity += sign * remaining;
        const amount = row.quantity * row.price;
        gain += row.side === 'BUY'
            ? proceeds - amount - directCosts(row, row.sales ?? [], fees, currency).charges
            : amount - tradeCharges(amount, 'SELL', fees, currency).total;
    }
    if (Math.abs(quantity) < 1e-9) return gain;
    if (quantity < 0 || !price) return null;
    const value = quantity * price;
    return gain + value - tradeCharges(value, 'SELL', fees, currency).total;
}
