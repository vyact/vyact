import {patternOverlay} from './patternOverlay';
import {describe, expect, it, vi} from 'vitest';
import {PATTERNS, currentLevels, detectPatterns} from './chartPatterns';

const bars = (values: number[]) => values.map(close => ({high: close + 1, low: close - 1, close}));
const base = [15, 17, 18, 20, 18, 15, 12, 10, 12, 15, 18, 20, 18, 15, 12, 10, 12, 15, 18];

describe('chart patterns', () => {
    it('lists reversal and continuation patterns after trend lines', () => {
        expect(PATTERNS).toEqual(['zones', 'currentZones', 'range', 'trend', 'inverseHeadShoulders', 'doubleBottom', 'continuationW']);
    });
    it('waits for confirmation and two touches on both sides', () => {
        expect(detectPatterns(bars(base.slice(0, -1))).ranges).toHaveLength(0);
        expect(detectPatterns(bars(base)).ranges).toEqual([{index: 3, end: 18, top: 21, bottom: 9}]);
    });
    it.each([25, 5])('ends the range before a close at %i', close => {
        expect(detectPatterns(bars([...base, close])).ranges[0].end).toBe(18);
    });
    it('keeps a wick and a small overshoot inside the range but rejects flat prices', () => {
        const result = detectPatterns([...bars(base), {high: 30, low: 15, close: 21.5}]);
        expect(result.ranges[0]).toMatchObject({end: 19, top: 21});
        expect(detectPatterns(bars(Array(100).fill(10))).ranges).toHaveLength(0);
    });
    it('does not borrow a low from before the first turn (Samsung, November 2023)', () => {
        const history = [
            [711,706,708], [722,715,722], [730,723,728], [730,723,725], [730,721,727], [734,727,728],
            [730,719,728], [732,722,724], [726,717,717], [721,711,713], [727,713,727], [728,722,727],
            [728,722,728], [725,717,720], [729,724,726], [724,712,712], [721,716,717], [719,711,715],
            [728,719,726], [730,722,730], [735,731,735], [735,728,728], [743,725,731], [740,732,733],
            [734,728,729], [734,728,734],
        ].map(([high, low, close]) => ({high, low, close}));
        expect(detectPatterns(history).ranges).not.toContainEqual(expect.objectContaining({index: 2, bottom: 706}));
    });
    it('connects descending highs', () => {
        const values = [...base];
        values[3] = 25;
        expect(detectPatterns(bars(values)).trends[0]).toMatchObject({index: 3, slope: -5 / 8});
    });
});

it('requests a redraw and paints both zones on the first selection without a range', () => {
    const rows = bars([...base, 16]).map((bar, i) => ({...bar, open: bar.close, volume: null, day: String(i)}));
    const chart = {timeScale: () => ({timeToCoordinate: Number})};
    const series = {priceToCoordinate: Number};
    const overlay = patternOverlay(chart as never, series as never, rows, ['zones']);
    const context = {setLineDash: vi.fn(), save: vi.fn(), restore: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), arc: vi.fn(), fill: vi.fn()};
    const target = {useMediaCoordinateSpace: (draw: (scope: unknown) => void) => draw({context, mediaSize: {width: 100}})};
    const requestUpdate = vi.fn(() => overlay.paneViews?.()[0].renderer()?.draw(target as never));
    overlay.attached?.({requestUpdate} as never);
    expect(requestUpdate).toHaveBeenCalledOnce();
    expect(context.fillRect).toHaveBeenCalledTimes(2);
});

it('anchors zones to the first touch only after the second is confirmed', () => {
    expect(detectPatterns(bars(base.slice(0, 14))).levels).toHaveLength(0);
    expect(detectPatterns(bars(base)).levels).toMatchObject([
        {index: 3, touches: [3, 11]}, {index: 7, touches: [7, 15]},
    ]);
});

it('rejects an old ceiling paired with a new floor after a decline', () => {
    const result = detectPatterns(bars([...base.slice(0, 14), 9, 4, 6, 8, 10, 9, 8, 6, 4, 6, 8, 9]));
    expect(result.levels).toHaveLength(2);
    expect(result.ranges).toHaveLength(0);
});

it('does not join highs across an intervening breakout', () => {
    const values = [...base];
    values[7] = 30;
    expect(detectPatterns(bars(values)).levels.filter(level => level.high)).toHaveLength(0);
});

it('detects alternating local turns even when the two highs miss the narrower zone tolerance', () => {
    const prices = [...base];
    prices[11] = 18;
    const result = detectPatterns(bars(prices));
    expect(result.levels.some(level => level.high)).toBe(false);
    expect(result.ranges).toEqual([{index: 3, end: 18, top: 21, bottom: 9}]);
});

it('does not draw a box around a steady decline', () => {
    expect(detectPatterns(bars(Array.from({length: 80}, (_, i) => 100 - i))).ranges).toEqual([]);
});

describe('trend selection', () => {
    // The middle low sits above the rising support but is too close to either endpoint.
    const lows = [16, 14, 12, 10, 14, 18, 19, 17, 16, 15, 17, 20, 19, 17, 15, 14, 17, 19, 21];
    it('connects non-adjacent confirmed lows and mirrored highs', () => {
        expect(detectPatterns(bars(lows.slice(0, -1))).trends).toHaveLength(0);
        expect(detectPatterns(bars(lows)).trends).toMatchObject([{index: 3, anchor: 15, high: false}]);
        expect(detectPatterns(bars(lows.map(v => 30 - v))).trends).toMatchObject([{index: 3, anchor: 15, high: true}]);
    });
    it('rejects a line that cuts through an intervening close', () => {
        const values = [...lows];
        values[9] = 10;
        expect(detectPatterns(bars(values)).trends).toHaveLength(0);
    });
    it('stops the extension at the original span even without a crossing', () => {
        const result = detectPatterns(bars([...lows, ...Array.from({length: 15}, (_, i) => 22 + i)]));
        expect(result.trends[0]).toMatchObject({index: 3, anchor: 15, end: 27});
    });
    it('ends the extension on the first close across the line', () => {
        const result = detectPatterns(bars([...lows, 11, 10]));
        expect(result.trends[0].end).toBe(19);
    });
});

describe('current levels', () => {
    const {levels} = detectPatterns(bars(base));
    it('reclassifies both sides without changing historical roles', () => {
        expect(currentLevels(levels, 25).map(l => l.role)).toEqual(['support', 'support']);
        expect(currentLevels(levels, 4).map(l => l.role)).toEqual(['resistance', 'resistance']);
        expect(levels.map(l => l.high)).toEqual([true, false]);
    });
    it('keeps overlapping zones neutral at the boundary and limits clutter', () => {
        const copies = Array.from({length: 10}, (_, i) => ({...levels[0], price: i * 10, width: 1}));
        expect(currentLevels([...copies, ...copies], 41).map(l => l.role).sort()).toEqual([
            'inside', 'resistance', 'resistance', 'resistance', 'support', 'support', 'support',
        ]);
    });
});
