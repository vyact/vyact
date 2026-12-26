import {expect, it, vi} from 'vitest';
import {latestRange, panChart} from './chartNavigation';

const bars = ['2023-12-01', '2024-12-01', '2025-12-01', '2026-12-01'].map(day => ({day}));
function mockScale(to: number) {
    return {
        timeToIndex: (day: string) => bars.findIndex(bar => bar.day === day) + 2,
        getVisibleLogicalRange: () => ({from: 1, to}),
        options: () => ({barSpacing: 4}),
        scrollPosition: () => to - 31,
        scrollToPosition: vi.fn(),
    } as unknown as Parameters<typeof panChart>[0];
}

it('restores selected dates ending at the last candle even with projected dates', () => {
    const scale = mockScale(3);
    expect(latestRange(scale, bars, 12)).toEqual({from: 4, to: 5});
    expect(latestRange(scale, bars, 24)).toEqual({from: 3, to: 5});
    expect(latestRange(scale, bars, 0)).toEqual({from: 2, to: 5});
});

const wheel = {deltaX: 30, deltaY: 3, deltaMode: 0, ctrlKey: false};
const day = bars[3].day;
it('clamps horizontal gestures and ignores further motion past the last candle', () => {
    const scale = mockScale(4);
    expect(panChart(scale, day, wheel)).toBe(true);
    expect(scale.scrollToPosition).toHaveBeenCalledWith(-26, false);
    const end = mockScale(5);
    expect(panChart(end, day, wheel)).toBe(true);
    expect(end.scrollToPosition).not.toHaveBeenCalled();
    expect(panChart(end, day, {...wheel, deltaX: -30})).toBe(true);
    expect(end.scrollToPosition).toHaveBeenCalledWith(-32, false);
});

it('leaves vertical zoom and pinch gestures to the chart at the right edge', () => {
    const end = mockScale(5);
    expect(panChart(end, day, {...wheel, deltaX: 1})).toBe(false);
    expect(panChart(end, day, {...wheel, ctrlKey: true})).toBe(false);
    expect(end.scrollToPosition).not.toHaveBeenCalled();
});
