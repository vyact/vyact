import type {DailyPrice} from '../../services/stockAnalysis';

export const PATTERNS = ['zones', 'currentZones', 'range', 'trend', 'trendBreaks', 'breaks', 'retest', 'pivots'] as const;
export type Pattern = typeof PATTERNS[number];
type Bar = Pick<DailyPrice, 'high' | 'low' | 'close'>;
type Point = {index: number; price: number};
export type Level = Point & {end: number; width: number; high: boolean; touches: number[]};
type Trend = Point & {anchor: number; end: number; slope: number; high: boolean};
type Mark = Point & {kind: 'trendBreaks' | 'breaks' | 'retest' | 'pivots'; up: boolean};
type Range = {index: number; end: number; top: number; bottom: number};
const TREND_LOOKBACK = 120;
const MIN_TREND_SPAN = 7;
const MAX_EXTENSION = 30;
const PIVOT_RADIUS = 3;
const LOOKBACK = 60;
const MIN_RANGE_SPAN = 12;
const MAX_IDLE_BARS = 30;
const RETEST_WINDOW = 15;
const VOLATILITY_PERIOD = 14;

// Scan local price action independently of long-lived support and resistance.
function findRange(bars: Bar[], end: number, earliest: number, volatility: number): Range | undefined {
    const last = end - PIVOT_RADIUS;
    if (last - earliest < MIN_RANGE_SPAN || !volatility) return;
    const swings: {index: number; side: number}[] = [];
    let top = -Infinity, bottom = Infinity;
    for (let start = last; start >= Math.max(earliest, end - LOOKBACK); start--) {
        top = Math.max(top, bars[start].high);
        bottom = Math.min(bottom, bars[start].low);
        if (start >= 2) {
            const neighbors = [bars[start - 2], bars[start - 1], bars[start + 1], bars[start + 2]];
            const high = neighbors.every(bar => bar.high <= bars[start].high);
            const low = neighbors.every(bar => bar.low >= bars[start].low);
            if (high !== low) swings.push({index: start, side: high ? 1 : -1});
        }
        const height = top - bottom;
        if (height > volatility * 6) break;
        if (swings.length < 4 || last - start < MIN_RANGE_SPAN || height < volatility * 1.8) continue;
        const tolerance = Math.min(height * 0.22, volatility * 0.85);
        let side = 0, turns = 0, first = -1, previous = -1;
        for (let k = swings.length - 1; k >= 0; k--) {
            const {index: j, side: next} = swings[k];
            if (next > 0 ? bars[j].high < top - tolerance : bars[j].low > bottom + tolerance) continue;
            if (next === side || (previous >= 0 && j - previous < 2)) continue;
            if (!side) first = j;
            side = next;
            previous = j;
            turns++;
        }
        if (turns < 4 || previous - first < MIN_RANGE_SPAN) continue;
        if (bars.slice(last + 1, end + 1).some(bar => bar.close > top || bar.close < bottom)) continue;
        return {index: first, end, top, bottom};
    }
}

function selectTrend(bars: Bar[], pivots: Point[], anchor: Point, high: boolean, volatility: number) {
    const direction = high ? 1 : -1;
    const end = anchor.index + PIVOT_RADIUS;
    let best: Trend | undefined;
    let bestScore = 0;
    for (const start of pivots) {
        const span = anchor.index - start.index;
        const change = anchor.price - start.price;
        if (span < MIN_TREND_SPAN || direction * change >= -volatility * 0.5) continue;
        const slope = change / span;
        const priceAt = (index: number) => start.price + slope * (index - start.index);
        let valid = true;
        for (let j = start.index + 1; j <= end; j++) {
            const limit = priceAt(j);
            const extreme = high ? bars[j].high : bars[j].low;
            if (direction * (bars[j].close - limit) > 0 || direction * (extreme - limit) > volatility * 0.6) {
                valid = false;
                break;
            }
        }
        if (!valid) continue;
        const touches = pivots.filter(point => point.index > start.index &&
            Math.abs(point.price - priceAt(point.index)) <= volatility * 0.4).length;
        // Reward repeated tests without letting a distant two-point line dominate.
        const score = Math.sqrt(span) + touches * 4;
        if (score > bestScore) {
            bestScore = score;
            best = {...start, anchor: anchor.index, high, slope, end};
        }
    }
    return best;
}

export function detectPatterns(bars: Bar[]) {
    const levels: Level[] = [], trends: Trend[] = [], marks: Mark[] = [], ranges: Range[] = [];
    const sides = [true, false].map(high => ({
        high, pivots: [] as Point[], points: [] as Point[], level: undefined as Level | undefined,
        trend: undefined as Trend | undefined, broken: undefined as Level | undefined,
    }));
    let range: Range | undefined;
    let lastRangeEnd = -1;
    let volatility = 0;
    bars.forEach(({high, low, close}, i) => {
        const previous = bars[i - 1]?.close ?? close;
        const movement = Math.max(high, previous) - Math.min(low, previous);
        volatility += (movement - volatility) / Math.min(i + 1, VOLATILITY_PERIOD);
        for (const side of sides) {
            const upper = side.high;
            const direction = upper ? 1 : -1;
            const broken = side.broken;
            if (broken) {
                const distance = direction * (close - broken.price);
                if (i - broken.end > RETEST_WINDOW || distance < -broken.width) side.broken = undefined;
                else if (low <= broken.price + broken.width && high >= broken.price - broken.width && distance > broken.width) {
                    marks.push({kind: 'retest', index: i, price: upper ? low : high, up: upper});
                    side.broken = undefined;
                }
            }
            const level = side.level;
            if (level) {
                level.end = i;
                if (direction * (close - level.price) > level.width) {
                    marks.push({kind: 'breaks', index: i, price: upper ? high : low, up: upper});
                    side.broken = level;
                    side.level = undefined;
                    side.points = [];
                } else if (i - level.touches[level.touches.length - 1] > MAX_IDLE_BARS) {
                    side.level = undefined;
                    side.points = [];
                }
            }
            const trend = side.trend;
            if (trend) {
                trend.end = i;
                const projected = trend.price + trend.slope * (i - trend.index);
                const extension = Math.min(MAX_EXTENSION, trend.anchor - trend.index);
                if (i - trend.anchor > extension) {
                    trend.end = i - 1;
                    side.trend = undefined;
                } else if (direction * (close - projected) > 0) {
                    marks.push({kind: 'trendBreaks', index: i, price: upper ? high : low, up: upper});
                    side.trend = undefined;
                }
                if (!side.trend) side.pivots = side.pivots.filter(point => point.index >= trend.anchor);
            }
            // Confirm a swing only after the right-hand bars have closed.
            const index = i - PIVOT_RADIUS;
            if (index < PIVOT_RADIUS) continue;
            const field = upper ? 'high' : 'low';
            const price = bars[index][field];
            const window = bars.slice(index - PIVOT_RADIUS, i + 1);
            if (window.some((bar, j) => direction * (bar[field] - price) > 0 ||
                (j < PIVOT_RADIUS && bar[field] === price))) continue;
            marks.push({kind: 'pivots', index, price, up: !upper});
            const width = volatility * 0.5;
            side.points = side.points.filter(point => index - point.index < LOOKBACK);
            const active = side.level;
            if (active && Math.abs(price - active.price) <= active.width) {
                active.touches.push(index);
            } else if (width > 0) {
                // A close through the proposed zone invalidates the earlier touch.
                const match = [...side.points].reverse().find(point => {
                    if (active && point.index <= active.touches[active.touches.length - 1]) return false;
                    if (Math.abs(point.price - price) > width) return false;
                    const center = (point.price + price) / 2;
                    return bars.slice(point.index, i + 1).every(bar => direction * (bar.close - center) <= width);
                });
                if (match) {
                    side.level = {index: match.index, end: i, price: (match.price + price) / 2,
                        width, high: upper, touches: [match.index, index]};
                    levels.push(side.level);
                }
            }
            side.pivots = side.pivots.filter(point => index - point.index <= TREND_LOOKBACK);
            const candidate = selectTrend(bars, side.pivots, {index, price}, upper, volatility);
            if (candidate && !side.trend) {
                side.trend = candidate;
                trends.push(candidate);
            } else if (candidate && side.trend && candidate.index === side.trend.index) {
                // A further touch extends the existing line instead of adding a near duplicate.
                Object.assign(side.trend, candidate);
            }
            side.pivots.push({index, price});
            side.points.push({index, price});
        }
        if (range) {
            const margin = (range.top - range.bottom) * 0.08;
            if (close <= range.top + margin && close >= range.bottom - margin) {
                range.end = i;
                return;
            }
            lastRangeEnd = range.end;
            range = undefined;
        }
        range = findRange(bars, i, lastRangeEnd + 1, volatility);
        if (range) ranges.push(range);
    });
    return {levels, trends, marks, ranges};
}

const LEVELS_PER_SIDE = 3;
type CurrentLevel<T extends Level> = T & {role: 'support' | 'resistance' | 'inside'};

export function currentLevels<T extends Level>(levels: T[], close: number): CurrentLevel<T>[] {
    const selected: CurrentLevel<T>[] = [];
    const distance = (level: Level) => Math.abs(level.price - close);
    const ranked = [...levels].sort((a, b) =>
        Number(distance(b) <= b.width) - Number(distance(a) <= a.width) ||
        distance(a) - distance(b) || b.touches.length - a.touches.length || b.end - a.end);
    for (const level of ranked) {
        const role = distance(level) <= level.width ? 'inside' : level.price < close ? 'support' : 'resistance';
        if (selected.filter(item => item.role === role).length >= LEVELS_PER_SIDE) continue;
        if (selected.some(item => Math.abs(item.price - level.price) <= item.width + level.width)) continue;
        selected.push({...level, role});
    }
    return selected;
}
