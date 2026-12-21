export class TradeApiError extends Error {}

export async function stockRequest<T>(path: string, method: 'GET' | 'PUT' | 'POST' | 'DELETE', signal: AbortSignal, body?: unknown): Promise<T> {
    const response = await fetch('/api/vyvow/' + path, {
        method, signal, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store',
    });
    if (!response.ok) {
        if (response.status === 502) {
            const error = await response.json().catch(() => null);
            if (error?.code === 'trade_api_error' && typeof error.params?.message === 'string' && error.params.message.trim()) {
                throw new TradeApiError(error.params.message);
            }
        }
        throw new Error(String(response.status));
    }
    return response.json();
}
