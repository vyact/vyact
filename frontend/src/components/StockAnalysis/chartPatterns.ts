import type {DailyPrice} from '../../services/stockAnalysis';

export const PATTERNS = ['zones', 'range', 'trend', 'trendBreaks', 'breaks', 'retest', 'pivots'] as const;
export type Pattern = typeof PATTERNS[number];
type Bar = Pick<DailyPrice, 'high' | 'low' | 'close'>;
type Point = {index: number; price: number};
type Level = Point & {end: number; width: number; high: boolean};
type Trend = Point & {end: number; slope: number; high: boolean};
type Mark = Point & {kind: 'trendBreaks' | 'breaks' | 'retest' | 'pivots'; up: boolean};
type Range = {index: number; end: number; top: number; bottom: number};
const PIVOT_RADIUS = 3;
const LOOKBACK = 60;
const RETEST_WINDOW = 15;
const VOLATILITY_PERIOD = 14;

export function detectPatterns(bars: Bar[]) {
    const levels: Level[] = [], trends: Trend[] = [], marks: Mark[] = [], ranges: Range[] = [];
    const sides = [true, false].map(high => ({
        high, points: [] as Point[], level: undefined as Level | undefined,
        trend: undefined as Trend | undefined, broken: undefined as Level | undefined,
    }));
    let range: Range | undefined;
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
                } else if (i - level.index >= LOOKBACK) side.level = undefined;
            }
            const trend = side.trend;
            if (trend) {
                trend.end = i;
                const projected = trend.price + trend.slope * (i - trend.index);
                if (direction * (close - projected) > 0) {
                    marks.push({kind: 'trendBreaks', index: i, price: upper ? high : low, up: upper});
                    side.trend = undefined;
                } else if (i - trend.index >= LOOKBACK) side.trend = undefined;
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
            const last = side.points[side.points.length - 1];
            const match = side.points.find(point => Math.abs(point.price - price) <= width);
            if (!side.level && match && width > 0) {
                const center = (match.price + price) / 2;
                if (direction * (close - center) <= width) {
                    side.level = {index: i, end: i, price: center, width, high: upper};
                    levels.push(side.level);
                }
            }
            if (last && direction * (price - last.price) < -width) {
                const slope = (price - last.price) / (index - last.index);
                if (direction * (close - price - slope * PIVOT_RADIUS) <= 0) {
                    side.trend = {...last, slope, end: i, high: upper};
                    trends.push(side.trend);
                }
            }
            side.points.push({index, price});
        }
        const [resistance, support] = sides.map(side => side.level);
        if (resistance && support && resistance.price - support.price > resistance.width + support.width) {
            if (!range || range.top !== resistance.price || range.bottom !== support.price) {
                range = {index: i, end: i, top: resistance.price, bottom: support.price};
                ranges.push(range);
            }
            range.end = i;
        } else range = undefined;
    });
    return {levels, trends, marks, ranges};
}
