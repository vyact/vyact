import {expect, it, vi} from 'vitest';
import {alignDrawingSet, chartMarkStore, earliestDay, type DrawingSet} from './chartDrawingSet';

const start = {day: '2026-11-02', value: 240};
const end = {day: '2026-12-01', value: 120};
const saved: DrawingSet = {
    interval: 'week', first: '2026-11-10', last: end.day, name: 'Test',
    drawings: [{kind: 'fibonacci', start: end, end: start}, {kind: 'horizontal', value: 42}],
    measurements: [{start, end}],
};

it('loads anchors before the viewport and realigns incomplete weekly candles without changing prices', () => {
    expect(earliestDay(saved)).toBe(start.day);
    const bars = ['2026-11-06', '2026-11-13', '2026-12-04'].map(day => ({day}));
    expect(alignDrawingSet(saved, bars.slice(1))).toBeUndefined();
    const result = alignDrawingSet(saved, bars);
    expect(result).toMatchObject({first: '2026-11-13', last: '2026-12-04',
        drawings: [{kind: 'fibonacci', start: {day: '2026-12-04', value: 120}, end: {day: '2026-11-06', value: 240}}, saved.drawings[1]],
        measurements: [{start: {day: '2026-11-06', value: 240}, end: {day: '2026-12-04', value: 120}}]});
});

it('hides all tools without discarding their saved positions', () => {
    const tools = <T>(items: T[]) => ({
        snapshot: () => items, clear: vi.fn(() => {items = [];}), restore: vi.fn((next: T[]) => {items = next;}),
        undo: vi.fn(), dispose: vi.fn(), setRows: vi.fn(), setEnabled: vi.fn(), setMode: vi.fn(),
    });
    const draw = tools(saved.drawings), ruler = tools(saved.measurements);
    const store = chartMarkStore(draw, ruler);
    store.setHidden(true);
    store.setHidden(true);
    expect(draw.snapshot()).toEqual([]);
    expect(ruler.snapshot()).toEqual([]);
    expect(store.snapshot().drawings).toEqual(saved.drawings);
    store.setHidden(false);
    expect(draw.snapshot()).toEqual(saved.drawings);
    expect(ruler.snapshot()).toEqual(saved.measurements);
});
