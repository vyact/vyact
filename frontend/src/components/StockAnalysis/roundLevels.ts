import type {StockMarket} from '../../services/stockAnalysis';

// Conservative common multiples for ordinary shares, in local currency.
// JP uses JPX "other issues" (also valid for finer TOPIX ticks).
// US and HK sub-cent quotes are limited by chart precision.
const bands: Record<StockMarket, [upper: number, tick: number][]> = {
    KR: [[2000, 1], [5000, 5], [20000, 10], [50000, 50], [200000, 100], [500000, 500], [Infinity, 1000]],
    JP: [[3000, 1], [5000, 5], [30000, 10], [50000, 50], [300000, 100], [500000, 500],
        [3000000, 1000], [5000000, 5000], [30000000, 10000], [50000000, 50000], [Infinity, 100000]],
    TW: [[10, .01], [50, .05], [100, .1], [500, .5], [1000, 1], [Infinity, 5]],
    HK: [[20, .01], [50, .02], [100, .05], [200, .1], [500, .2], [1000, .5], [2000, 1], [5000, 2], [Infinity, 5]],
    US: [[Infinity, .01]],
    CN: [[Infinity, .01]],
};

export function roundLevels(low: number, high: number, count: number, precision: number, market?: StockMarket) {
    const scale = 10 ** precision;
    const bottom = Math.max(0, low) * scale;
    const top = high * scale;
    const gap = (top - bottom) / count;
    if (!Number.isFinite(gap) || gap <= 0 || !Number.isSafeInteger(Math.ceil(top))) return [];

    // Work in display units so decimal ticks divide exactly. A level at a
    // band boundary is valid on either grid.
    const ticks = market ? bands[market].filter(([upper], i, rows) =>
        upper > low && (!i || rows[i - 1][0] < high)
    ).map(([, tick]) => Math.max(1, Math.round(tick * scale))) : [];
    let unit = 10 ** Math.max(0, Math.floor(Math.log10(gap)));
    let step: number | undefined;
    while (!step) {
        // Allow up to 1.5x the target interval count before jumping from 2 to 5.
        step = [unit, 2 * unit, 5 * unit].find(n =>
            n >= gap * (n === 2 * unit ? 2 / 3 : 0.9) && ticks.every(t => n % t === 0));
        unit *= 10;
    }
    const first = Math.max(1, Math.ceil(bottom / step - 1e-9));
    const last = Math.floor(top / step + 1e-9);
    const prices: number[] = [];
    for (let i = first; i <= last; i++) prices.push(i * step / scale);
    return prices;
}

export function roundStrength(price: number, high: number, precision: number) {
    const scale = 10 ** precision;
    const decade = 10 ** Math.max(0, Math.floor(Math.log10(high * scale)));
    const ticks = Math.round(price * scale);
    if (ticks % decade === 0) return 'major';
    if ((ticks * 2) % decade === 0) return 'middle';
    return 'detail';
}
