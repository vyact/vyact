export const STOCK_DOMAIN_CHANGED = 'vyact:vyvow-stock-domain-changed';
export type StockConnection = {origin: string; confirmed: boolean};

export async function stockRequest<T>(path: string, method: 'GET' | 'PUT' | 'POST', signal: AbortSignal, body?: unknown): Promise<T> {
    const response = await fetch('/api/vyvow/' + path, {
        method, signal, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store',
    });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
}

export const vyvowStock = {
    settings: (signal: AbortSignal) => stockRequest<StockConnection>('stock/settings', 'GET', signal),
    save: (origin: string, signal: AbortSignal) => stockRequest<StockConnection>('stock/settings', 'PUT', signal, {origin}),
};
