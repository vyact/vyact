import {stockRequest} from './vyvowStock';

const key = 'vyact.stock.futuresExpiry.KR';
let pending: Promise<string | null> | undefined;

// The contract remains current through the entire expiry day in Korea.
export function expiryDeadline(day: string) {
    return Date.parse(day + 'T00:00:00+09:00') + 86_400_000;
}

function valid(day: string | null): day is string {
    return !!day && /^\d{4}-\d{2}-\d{2}$/.test(day) && expiryDeadline(day) > Date.now()
        && new Date(day).toISOString().slice(0, 10) === day;
}

export function cachedExpiry() {
    try {
        const day = localStorage.getItem(key);
        return valid(day) ? day : null;
    } catch {
        return null;
    }
}

export function loadExpiry() {
    const cached = cachedExpiry();
    if (cached) return Promise.resolve(cached);
    // Share the request across remounts, including React Strict Mode.
    return pending ??= stockRequest<string | null>('stock/futures-expiry', 'GET', new AbortController().signal)
        .then(day => {
            if (!valid(day)) return null;
            try { localStorage.setItem(key, day); } catch { /* Storage may be disabled. */ }
            return day;
        }).finally(() => { pending = undefined; });
}
