import {DEFAULT_MOVING_AVERAGES, MAX_MA_PERIOD, type MovingAverage} from './chartData';

export function readMovingAverages(storageKey: string): MovingAverage[] {
    try {
        const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
        if (Array.isArray(stored)) {
            const entries = stored.map((entry, index) => typeof entry === 'number' ? {
                period: entry, color: DEFAULT_MOVING_AVERAGES[index % DEFAULT_MOVING_AVERAGES.length].color,
            } : entry);
            if (entries.every(entry => entry && Number.isInteger(entry.period) && entry.period >= 1
                && entry.period <= MAX_MA_PERIOD && /^#[0-9a-f]{6}$/i.test(entry.color))) return entries;
        }
    } catch {
        // Use the default periods if storage is unavailable.
    }
    return DEFAULT_MOVING_AVERAGES;
}
export function persistMovingAverages(storageKey: string, values: MovingAverage[]) {
    try {localStorage.setItem(storageKey, JSON.stringify(values));}
    catch { /* Retain the selection in memory. */ }
}
