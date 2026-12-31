import {roundLevels, roundStrength} from './roundLevels';
import {expect, it, vi} from 'vitest';
import {attachPriceOverlay, profileAtPrice, profileBarColor, profileAt, profileDetails, volumeProfile} from './priceOverlay';

it('weights partial overlaps and assigns a flat bar at the upper boundary once', () => {
    const rows = volumeProfile([
        {low: 0, high: 20, volume: 100},
        {low: 5, high: 20, volume: 60},
        {low: 20, high: 20, volume: 10},
        {low: 0, high: 10, volume: null},
    ], 2);
    expect(rows.map(row => row.volume)).toEqual([70, 100]);
});

it('handles an empty or constant visible range', () => {
    expect(volumeProfile([], 32)).toEqual([]);
    expect(volumeProfile([{low: 1, high: 1, volume: 5}], 32)).toEqual([{low: 1, high: 1, volume: 5}]);
});

it('spreads Samsung levels across the visible range and respects KRX ticks on zoom', () => {
    expect(roundLevels(35000, 460000, 8, 0, 'KR')).toEqual([50000, 100000, 150000, 200000, 250000, 300000, 350000, 400000, 450000]);
    expect(roundLevels(199900, 200500, 8, 0, 'KR')).toEqual([200000, 200500]);
});

it('keeps 20k spacing across both views and adds smaller levels on zoom', () => {
    expect(roundLevels(75000, 250000, 8, 0, 'KR')).toEqual([80000, 100000, 120000, 140000, 160000, 180000, 200000, 220000, 240000]);
    expect(roundLevels(25000, 260000, 8, 0, 'KR')).toEqual([
        40000, 60000, 80000, 100000, 120000, 140000, 160000, 180000, 200000, 220000, 240000, 260000,
    ]);
    expect(roundLevels(100000, 170000, 8, 0, 'KR')).toContain(110000);
    expect([100000, 150000, 110000].map(p => roundStrength(p, 170000, 0))).toEqual(['major', 'middle', 'detail']);
});

it('aligns narrow ranges to local stock grids and keeps indices independent', () => {
    expect(roundLevels(4000, 4010, 8, 2, 'JP')).toEqual([4000, 4005, 4010]);
    expect(roundLevels(1000, 1010, 8, 2, 'TW')).toEqual([1000, 1005, 1010]);
    expect(roundLevels(21, 21.05, 8, 2, 'HK')).toEqual([21, 21.02, 21.04]);
    expect(roundLevels(1, 1.03, 8, 2, 'CN')).toEqual([1, 1.01, 1.02, 1.03]);
    expect(roundLevels(150, 190, 8, 2, 'US')).toEqual([150, 155, 160, 165, 170, 175, 180, 185, 190]);
    expect(roundLevels(4000, 4001, 2, 2)).toEqual([4000, 4000.5, 4001]);
});

it('ranks by visible volume and gives equal bins the same rank', () => {
    const rows = [30, 10, 30, 0, 50].map((volume, low) => ({volume, low, high: low + 1}));
    const hit = {row: rows[0], top: 10, height: 5, width: 20, chartWidth: 100, isCurrent: false};
    expect(profileDetails(rows, hit)).toMatchObject({rank: 2, count: 5, share: 0.25});
});

it('keeps the separator interactive without capturing candles beyond the bar', () => {
    const row = {low: 10, high: 20, volume: 100};
    const first = {row, top: 10, height: 8, width: 50, chartWidth: 300, isCurrent: false};
    const next = {...first, top: 18, width: 30};
    const rects = [first, next];
    expect(profileAt(rects, 20, 17.5)).toBe(first);
    expect(profileAt(rects, 20, 18)).toBe(next);
    expect(profileAt(rects, 40, 18)).toBeUndefined();
});

it('increases bar opacity with relative volume and reserves gold for the peak', () => {
    expect(profileBarColor(1, 1000)).toBe('#579CC53b');
    expect(profileBarColor(500, 1000)).toBe('#579CC557');
    expect(profileBarColor(999, 1000)).toBe('#579CC573');
    expect(profileBarColor(1000, 1000)).toBe('#F5B544a6');
});

it('marks the latest close in one bin, including shared edges and the highest price', () => {
    const rows = volumeProfile([{low: 10, high: 30, volume: 100}], 2);
    expect(profileAtPrice(rows, 10)).toBe(rows[0]);
    expect(profileAtPrice(rows, 20)).toBe(rows[1]);
    expect(profileAtPrice(rows, 30)).toBe(rows[1]);
    expect(profileAtPrice(rows, 31)).toBeUndefined();
    const flat = volumeProfile([{low: 10, high: 10, volume: 5}], 32);
    expect(profileAtPrice(flat, 10)).toBe(flat[0]);
});

it('hides clipped labels and restores badges after the cursor leaves', () => {
    const attachPrimitive = vi.fn();
    const series = {
        attachPrimitive,
        getPane: () => ({getHeight: () => 500}),

        coordinateToPrice: (y: number) => 103000 - y * 8,
        priceToCoordinate: (price: number) => (103000 - price) / 8,
    };
    type Args = Parameters<typeof attachPriceOverlay>;
    vi.stubGlobal('document', {documentElement: {dataset: {theme: 'dark'}}});
    try {
        const overlay = attachPriceOverlay({timeScale: vi.fn()} as unknown as Args[0], series as unknown as Args[1],
            'roundNumbers', [{close: 101000}] as Args[3], {levels: 4}, 0, 'ko-KR');
        const labels = () => attachPrimitive.mock.calls[0][0].priceAxisViews();
        const prices = () => labels().map((label: {text(): string}) => label.text());
        expect(prices()).toEqual(['100,000', '102,000']);
        expect(overlay.filterTicks([100080, 100500, 102000], String)).toEqual(['', '100500', '']);
        overlay.setCursor(137, true);
        expect(prices()).toEqual(['100,000']);
        overlay.setCursor(345, true);
        expect(prices()).toEqual(['102,000']);
        overlay.setCursor();
        expect(prices()).toEqual(['100,000', '102,000']);
    } finally {
        vi.unstubAllGlobals();
    }
});
