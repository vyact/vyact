import {expect, it} from 'vitest';
import {chartPeriodRange, periodViewport} from './chartPeriodRange';

const bars = ['2023-01-01', '2024-02-19', '2024-08-19', '2025-02-19', '2025-02-20',
    '2025-12-18', '2026-08-19', '2026-12-18'].map(day => ({day}));

it('centers an older sale in the one-year view and preserves the endpoint for longer periods', () => {
    expect(chartPeriodRange(bars, 12, '2024-08-19').range).toEqual({from: 1, to: 3});
    expect(chartPeriodRange(bars, 24, '2024-08-19').range).toEqual({from: 1, to: 3});
    expect(chartPeriodRange(bars, 0, '2024-08-19').range).toEqual({from: 0, to: 7});
});

it('keeps the latest candle for recent sales and open positions', () => {
    for (const day of ['2026-08-19', undefined]) {
        expect(chartPeriodRange(bars, 12, day).range).toEqual({from: 5, to: 7});
    }
});

it('clamps month ends and uses the last available session on or before the cutoff', () => {
    const sessions = ['2023-08-31', '2024-02-28', '2024-03-01', '2024-12-30'].map(day => ({day}));
    expect(chartPeriodRange(sessions, 12, '2023-08-31').range.to).toBe(1);
});

it('keeps the first daily session when axis widths change the plot spacing', () => {
    const {from, to} = periodViewport({from: 10, to: 254});
    for (const width of [903, 1046, 1124]) {
        const spacing = width / (to - from + 1);
        expect(Math.floor(to - width / spacing + 1)).toBe(10);
    }
    expect(to).toBe(254);
});
