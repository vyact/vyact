import type {StockMarket} from '../../services/stockAnalysis';
import {assertOk} from '../../utils/apiError';
import {useEffect, useMemo, useRef, useState} from 'react';

export interface TradeLeg {
    date: string;
    price: number;
    quantity: number;
}

export interface Purchase extends TradeLeg {
    purchases?: TradeLeg[];
}

export interface DirectEntry extends Purchase {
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
    const [saving, setSaving] = useState(false);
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
        setSaving(true);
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
        }).catch(() => {if (pending.current === next) setFailed(true);})
            .finally(() => {if (!pending.current || pending.current === next) setSaving(false);});
    }
    return {items, saving, loaded, failed, save, retrySave: () => {
        if (pending.current) save(rows => rows);
        else setVersion(value => value + 1);
    }};
}

export function purchaseLegs(buy: Purchase) {
    return [buy, ...(buy.purchases ?? [])];
}

export function latestTradeDate(row: DirectEntry) {
    return [...purchaseLegs(row), ...(row.sales ?? [])].reduce((date, leg) => leg.date > date ? leg.date : date, row.date);
}

// Legacy records keep the first purchase at the root. Same-day buys precede sales.
export function orderedTrades(buy: Purchase, sales: TradeLeg[]) {
    return [...purchaseLegs(buy).map(leg => ({leg, sale: false})),
        ...sales.map(leg => ({leg, sale: true}))].sort((a, b) => a.leg.date.localeCompare(b.leg.date));
}

// Reserve shares required by later sales, even when later purchases are already entered.
export function saleLimits(buy: Purchase, sales: TradeLeg[]) {
    const trades = orderedTrades(buy, sales);
    const balances = new Map<TradeLeg, number>();
    let balance = 0;
    for (const {leg, sale} of trades) {
        balance += sale ? -leg.quantity : leg.quantity;
        if (sale) balances.set(leg, balance);
    }
    let minimum = Infinity;
    for (const {leg, sale} of trades.reverse()) {
        if (!sale) continue;
        minimum = Math.min(minimum, balances.get(leg)!);
        balances.set(leg, Math.max(0, Number((minimum + leg.quantity).toFixed(8))));
    }
    return balances;
}

export function saleSummary(buy: Purchase, sales: TradeLeg[]) {
    const {remaining, proceeds, realized} = directCosts(buy, sales, zeroFees);
    return {remaining, proceeds, realized};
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
    return new Intl.NumberFormat(locale, {minimumFractionDigits: digits, maximumFractionDigits: digits});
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

export function directCosts(buy: Purchase, sales: TradeLeg[], fees: JournalFees = zeroFees, currency = 'USD') {
    let remaining = 0, cost = 0, proceeds = 0, charges = 0, average = 0, realized = 0;
    let heldFees = 0, oversold = false;
    for (const {leg, sale} of orderedTrades(buy, sales)) {
        const amount = leg.quantity * leg.price;
        const fee = tradeCharges(amount, sale ? 'SELL' : 'BUY', fees, currency).total;
        charges += fee;
        if (!sale) {
            const next = Number((remaining + leg.quantity).toFixed(8));
            if (next > 0) average = (remaining * average + amount) / next;
            remaining = next;
            heldFees += fee;
            cost += amount;
        } else {
            const next = Number((remaining - leg.quantity).toFixed(8));
            if (next < 0) oversold = true;
            const allocated = next > 0 ? truncateCost(heldFees * leg.quantity / remaining, currency) : heldFees;
            heldFees -= allocated;
            realized += amount - leg.quantity * average - allocated - fee;
            remaining = next;
            proceeds += amount;
        }
    }
    return {remaining, cost, average, proceeds, charges, realized, oversold,
        breakEven: breakEvenPrice(cost + charges - proceeds, remaining, fees, currency)};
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
    const {items: direct, saving, save, failed, retrySave, loaded} = useDirectEntries();
    const entries = useMemo(() => {
        const grouped = new Map<string, DirectEntry[]>();
        for (const row of [...direct].sort((a, b) => latestTradeDate(b).localeCompare(latestTradeDate(a)))) {
            if (!grouped.has(row.key)) grouped.set(row.key, []);
            grouped.get(row.key)!.push(row);
        }
        return grouped;
    }, [direct]);
    return {entries, fees, saving, save, loaded, failed, retrySave, loading: !loaded && !failed};
}

export function tradeTotals(rows: DirectEntry[]) {
    const totals = {BUY: 0, SELL: 0};
    for (const row of rows) {
        for (const leg of purchaseLegs(row)) totals[row.side] += leg.price * leg.quantity;
        for (const sale of row.sales ?? []) totals.SELL += sale.price * sale.quantity;
    }
    return totals;
}

export function journalValuation(rows: DirectEntry[], price?: number | null, fees: JournalFees = zeroFees, currency = 'USD') {
    let gain = 0;
    let quantity = 0;
    for (const row of rows) {
        if (row.side === 'SELL') {
            quantity -= row.quantity;
            const amount = row.quantity * row.price;
            gain += amount - tradeCharges(amount, 'SELL', fees, currency).total;
            continue;
        }
        const result = directCosts(row, row.sales ?? [], fees, currency);
        quantity += result.remaining;
        gain += result.proceeds - result.cost - result.charges;
    }
    if (Math.abs(quantity) < 1e-9) return {gain, heldValue: 0};
    if (quantity < 0 || !price) return null;
    const value = quantity * price;
    const heldValue = value - tradeCharges(value, 'SELL', fees, currency).total;
    return {gain: gain + heldValue, heldValue};
}

export function journalGain(...args: Parameters<typeof journalValuation>) {
    return journalValuation(...args)?.gain ?? null;
}
