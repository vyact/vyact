import type {Pattern} from './chartPatterns';

type Bar = {low: number; high: number; close: number};
type Point = {index: number; price: number};
type Bottom = {
    kind: 'inverseHeadShoulders' | 'doubleBottom' | 'continuationW';
    path: Point[];
    neckline: Point[];
    breakout: boolean;
};

const MAX_SPAN = 120;
const MIN_SPACING = 6;
const MIN_REBOUND = 0.05;
const REVERSAL_SPACING = 10;
const REVERSAL_REBOUND = 0.08;
const MIN_TREND_MOVE = 0.15;
const RISE_LOOKBACK = 20;
const MAX_LOW_GAP = 0.05;
const MIN_RECOVERY = 0.7;

function peak(bars: Bar[], start: number, end: number): Point {
    let index = start;
    for (let i = start + 1; i < end; i++) if (bars[i].high > bars[index].high) index = i;
    return {index, price: bars[index].high};
}

function matchBottom(bars: Bar[], kind: Bottom['kind'], left: Point, right: Point, head?: Point): Bottom | undefined {
    const span = right.index - left.index;
    const reversal = kind === 'doubleBottom';
    const floor = Math.min(left.price, right.price);
    const higher = Math.max(left.price, right.price);
    if (span > MAX_SPAN || span < (reversal ? REVERSAL_SPACING : MIN_SPACING) || floor <= 0 || higher - floor > floor * MAX_LOW_GAP) return;
    if (head) {
        const balance = (head.index - left.index) / span;
        if (balance < 0.3 || balance > 0.7 || head.price >= floor || floor - head.price <= higher - floor) return;
    }
    const a = peak(bars, left.index + 1, (head ?? right).index);
    const b = head ? peak(bars, head.index + 1, right.index) : a;
    const height = Math.min(a.price, b.price) - higher;
    if (height < higher * (reversal ? REVERSAL_REBOUND : MIN_REBOUND) || higher - floor > height * 0.6) return;
    if (head && (floor - head.price < height * 0.35 || Math.abs(a.price - b.price) > height * 0.5)) return;
    const path = head ? [left, a, head, b, right] : [left, a, right];
    if (path.some((point, i) => i && point.index - path[i - 1].index < 2)) return;

    // Require a decline into the first trough and keep the actual lows intact.
    const start = peak(bars, Math.max(0, left.index - span), left.index);
    if (start.price < Math.max(a.price, b.price) || left.index - start.index < 3) return;
    const decline = (start.price - left.price) / start.price;
    if (reversal && decline < MIN_TREND_MOVE) return;
    if (kind === 'continuationW') {
        // A shallow pullback must follow an actual advance and hold above its origin.
        const origin = bars[Math.max(0, start.index - RISE_LOOKBACK)].close;
        if (decline >= MIN_TREND_MOVE || start.index < MIN_SPACING || origin <= 0 ||
            start.price < origin * (1 + MIN_TREND_MOVE) || floor <= origin) return;
    }
    for (let i = start.index; i < right.index; i++) {
        const minimum = i <= a.index ? left.price : head && i < b.index ? head.price : right.price;
        if (bars[i].low < minimum) return;
    }
    const slope = head ? (b.price - a.price) / (b.index - a.index) : 0;
    const limit = Math.min(bars.length - 1, right.index + span);
    for (let index = right.index + 1; index <= limit; index++) {
        const price = b.price + slope * (index - b.index);
        const {low, close} = bars[index];
        if (low < right.price || price < higher + height * 0.5) return;
        const breakout = close > price;
        if (!breakout && (index !== bars.length - 1 || close < right.price + (price - right.price) * MIN_RECOVERY)) continue;
        return {kind, breakout, path: [start, ...path, {index, price: close}], neckline: [a, {index, price}]};
    }
}

export function findBottoms(bars: Bar[], lows: Point[], selected: Pattern[]) {
    const results: Bottom[] = [];
    for (const kind of ['inverseHeadShoulders', 'doubleBottom', 'continuationW'] as const) {
        if (!selected.includes(kind)) continue;
        const triple = kind === 'inverseHeadShoulders';
        let previousEnd = -1;
        for (let i = triple ? 2 : 1; i < lows.length; i++) {
            const left = lows[i - (triple ? 2 : 1)];
            if (left.index <= previousEnd) continue;
            const match = matchBottom(bars, kind, left, lows[i], triple ? lows[i - 1] : undefined);
            if (!match) continue;
            results.push(match);
            previousEnd = match.path[match.path.length - 1].index;
        }
    }
    return results;
}
