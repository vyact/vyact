import {expect, it} from 'vitest';
import {profileAtPrice, profileBarColor, profileAt, profileDetails, roundNumbers, volumeProfile} from './priceOverlay';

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

it('keeps round levels inside the axis including decimal boundaries', () => {
    expect(roundNumbers(101000, 279000, 4, 0)).toEqual([150000, 200000, 250000]);
    expect(roundNumbers(0.1, 0.3, 2, 2)).toEqual([0.1, 0.2, 0.3]);
    expect(roundNumbers(1, 3, 8, 0)).toEqual([1, 2, 3]);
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
