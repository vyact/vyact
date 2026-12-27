import {expect, it} from 'vitest';
import {fibonacciLabelPositions} from './chartFibonacci';

it('keeps spaced labels immediately above their own lines', () => {
    const lines = [82, 102, 120, 150, 170, 191, 217, 259];
    expect(fibonacciLabelPositions(lines, 400, true).map(p => p.top)).toEqual(lines.map(y => y - 9));
});

it.each([0, 145, 310])('fits all eight crowded levels near y=%i', start => {
    const positions = fibonacciLabelPositions([0, 10, 19, 34, 45, 56, 69, 90].map(y => y + start), 400, true);
    expect(positions).toHaveLength(8);
    expect(positions[0].top).toBeGreaterThanOrEqual(26);
    expect(positions[7].top).toBeLessThanOrEqual(392);
    positions.slice(1).forEach(({top}, i) => expect(top - positions[i].top).toBeGreaterThanOrEqual(16));
});

it('keeps both endpoints on a short pane', () => {
    const positions = fibonacciLabelPositions([5, 10, 15, 20, 25, 30, 35, 40], 50, true);
    expect(positions.map(p => p.index)).toEqual([0, 7]);
});

it('shares displacement between crowded labels without moving isolated ones', () => {
    const positions = fibonacciLabelPositions([50, 100, 104, 108, 180], 220, true);
    expect(positions.map(p => p.top)).toEqual([41, 79, 95, 111, 171]);
});

it('packs labels above the latest candle until the header reaches the chart ceiling', () => {
    const lines = [140, 148, 155, 166, 174, 182, 192, 205];
    const positions = fibonacciLabelPositions(lines, 400, true, true);
    expect(positions[7].top).toBe(196);
    positions.forEach(({index, top}) => expect(top).toBeLessThanOrEqual(lines[index] - 9));
    const crowded = fibonacciLabelPositions(lines.map(y => y - 120), 400, true, true);
    expect(crowded[0].top).toBe(26);
    expect(crowded[7].top).toBe(26 + 7 * 16);
});
