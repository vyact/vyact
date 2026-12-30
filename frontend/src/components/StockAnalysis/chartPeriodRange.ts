import type {ChartPeriod} from './chartPeriodPreference';

const MONTHS_AFTER_SALE = 6;

function shiftMonths(day: string, months: number) {
    const date = new Date(day + 'T00:00:00Z');
    const originalDay = date.getUTCDate();
    date.setUTCMonth(date.getUTCMonth() + months, 1);
    const monthEnd = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(originalDay, monthEnd));
    return date.toISOString().slice(0, 10);
}

// Keep the full series available for panning and the latest-candle action.
export function chartPeriodRange(bars: readonly {day: string}[], months: ChartPeriod, sellDay?: string) {
    let to = bars.length - 1;
    if (!months) return {range: {from: 0, to}, needsOlder: false};
    if (sellDay && sellDay >= bars[0].day && sellDay < bars[to].day) {
        const cutoff = shiftMonths(sellDay, MONTHS_AFTER_SALE);
        while (to > 1 && bars[to].day > cutoff) to--;
    }
    const start = shiftMonths(bars[to].day, -months);
    const from = Math.min(bars.findIndex(bar => bar.day >= start), to - 1);
    return {range: {from, to}, needsOlder: bars[0].day > start};
}

// lightweight-charts floors the left index after converting pixel spacing back to bars.
// Stay just inside the first bar so floating-point error cannot include the prior session.
export function periodViewport({from, to}: {from: number; to: number}) {
    return {from: from < to ? from + 1e-7 : from, to};
}
