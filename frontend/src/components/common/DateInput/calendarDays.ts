export const GRID_DAYS = 42;

export function localDay(date = new Date()) {
    return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0')].join('-');
}

export function monthKey(year: number, index: number) {
    return new Date(Date.UTC(year, index, 1)).toISOString().slice(0, 7);
}

export function calendarDays(month: string) {
    const first = new Date(month + '-01T00:00:00Z');
    const start = first.getTime() - first.getUTCDay() * 86400000;
    return Array.from({length: GRID_DAYS}, (_, index) => new Date(start + index * 86400000).toISOString().slice(0, 10));
}

export function clampDate(value: string, min?: string, max?: string) {
    return min && value < min ? min : max && value > max ? max : value;
}
