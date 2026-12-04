const CHART_REFRESH_STORAGE_KEY = 'vyact:stock-analysis:chart-refresh-seconds';
const MAP_REFRESH_STORAGE_KEY = 'vyact:stock-analysis:map-refresh-seconds';
export const REFRESH_INTERVALS = [10, 30, 60, 300] as const;
export const DEFAULT_REFRESH_SECONDS = 30;

function readRefreshSeconds(storageKey: string): number {
    try {
        const seconds = Number(localStorage.getItem(storageKey));
        if (REFRESH_INTERVALS.some(value => value === seconds)) return seconds;
    } catch { /* Use the default when storage is unavailable. */ }
    return DEFAULT_REFRESH_SECONDS;
}

function saveRefreshSeconds(storageKey: string, seconds: number): void {
    if (!REFRESH_INTERVALS.some(value => value === seconds)) return;
    try {localStorage.setItem(storageKey, String(seconds));} catch { /* Keep the session preference. */ }
}

export const readChartRefreshSeconds = () => readRefreshSeconds(CHART_REFRESH_STORAGE_KEY);
export const saveChartRefreshSeconds = (seconds: number) => saveRefreshSeconds(CHART_REFRESH_STORAGE_KEY, seconds);
export const readMapRefreshSeconds = () => readRefreshSeconds(MAP_REFRESH_STORAGE_KEY);
export const saveMapRefreshSeconds = (seconds: number) => saveRefreshSeconds(MAP_REFRESH_STORAGE_KEY, seconds);
