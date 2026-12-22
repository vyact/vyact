// searchTx returns one cumulative execution per Korean trading-day order.
export interface QuarterlyOrder {
    stocksByStrategyId: number;
    txType: string;
    txCVol: number;
    txCP: number;
    createdAt: string;
}

interface Holding {
    id: number;
    byProgram?: string;
    buyTtVol: number;
    buyTtP: number;
    sellTtVol: number;
    sellTtP: number;
    startBuyDate?: string | null;
    endBuyDate?: string | null;
    startSellDate?: string | null;
    endSellDate?: string | null;
    lastP: number;
    status: string;
}

export async function fetchOrders(request: (size: number) => Promise<QuarterlyOrder[]>) {
    // searchTx has a LIMIT but no offset. Never use a truncated order list.
    for (let size = 300; ; size *= 2) {
        const rows = await request(size);
        if (!Array.isArray(rows)) throw new Error('Invalid order history');
        if (rows.length < size) return rows;
    }
}

function totalsAt(orders: QuarterlyOrder[], volume: number, amount: number, start?: string | null, end?: string | null) {
    const empty = {volume: 0, amount: 0};
    const total = {volume, amount};
    const first = start?.slice(0, 10);
    const last = end?.slice(0, 10);
    const history = new Map<string, typeof total>();
    let cumulative = empty;
    for (const order of orders) {
        cumulative = {
            volume: cumulative.volume + order.txCVol,
            amount: cumulative.amount + order.txCP * order.txCVol,
        };
        history.set(order.createdAt.slice(0, 10), cumulative);
    }
    const dates = [...history.keys()].reverse();
    return (date: string) => {
        if (!volume || (first && date < first)) return empty;
        // A cleared order log cannot reconstruct intermediate fills across multiple days.
        if (cumulative.volume !== volume) return last && date >= last ? total : null;
        const day = dates.find(key => key <= date);
        if (!day) return empty;
        // The strategy total retains any rounding difference in the order average.
        return day === dates[0] ? total : history.get(day)!;
    };
}

export function positionHistory(orders: QuarterlyOrder[], today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
}).format(new Date())) {
    const grouped = new Map<number, QuarterlyOrder[]>();
    for (const order of orders) {
        if (!(order.txCVol > 0 && order.txCP > 0 && order.createdAt)) continue;
        const rows = grouped.get(order.stocksByStrategyId) ?? [];
        rows.push(order);
        grouped.set(order.stocksByStrategyId, rows);
    }
    return (row: Holding) => {
        const rows = (grouped.get(row.id) ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        const buys = totalsAt(rows.filter(tx => tx.txType === 'BUY'), row.buyTtVol, row.buyTtP, row.startBuyDate, row.endBuyDate);
        const sales = totalsAt(rows.filter(tx => tx.txType === 'SELL'), row.sellTtVol, row.sellTtP, row.startSellDate, row.endSellDate);
        return (date: string, close?: number) => {
            const live = date === today;
            const buy = live ? {volume: row.buyTtVol, amount: row.buyTtP} : buys(date);
            if (!buy) return null;
            if (!buy.volume) return undefined;
            const sale = live ? {volume: row.sellTtVol, amount: row.sellTtP} : sales(date);
            if (!sale || sale.volume > buy.volume) return null;
            const remaining = buy.volume - sale.volume;
            const sold = remaining === 0 || (live && row.status === 'FINISH');
            const buyPrice = Math.floor(buy.amount / buy.volume);
            const price = sold ? Math.floor(sale.amount / sale.volume) : live ? row.lastP ?? buyPrice : close;
            if (!price || price <= 0 || !Number.isFinite(price)) return null;
            return {buyPrice, price, sold, cost: buy.amount, basis: row.byProgram === 'Y' ? buy.amount : 0,
                value: sale.amount + (sold ? 0 : remaining * price)};
        };
    };
}
