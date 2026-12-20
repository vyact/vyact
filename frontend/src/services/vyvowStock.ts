export async function stockRequest<T>(path: string, method: 'GET' | 'PUT' | 'POST' | 'DELETE', signal: AbortSignal, body?: unknown): Promise<T> {
    const response = await fetch('/api/vyvow/' + path, {
        method, signal, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store',
    });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
}
