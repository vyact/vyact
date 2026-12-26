import {afterEach, expect, it, vi} from 'vitest';
import type {IChartApi, ISeriesApi} from 'lightweight-charts';
import {attachChartRuler} from './chartRuler';

const setMarkers = vi.hoisted(() => vi.fn());
vi.mock('lightweight-charts', () => ({LineSeries: {}, createSeriesMarkers: () => ({setMarkers})}));
afterEach(() => vi.unstubAllGlobals());

it('cancels only the pending ruler point and lets the next click start a new measurement', () => {
    const listeners = new Map<string, (event: object) => void>();
    const addEventListener = (name: string, listener: (event: object) => void) => listeners.set(name, listener);
    vi.stubGlobal('window', {addEventListener});
    vi.stubGlobal('Element', class {});
    vi.stubGlobal('ResizeObserver', class {observe() {}});
    vi.stubGlobal('getComputedStyle', () => ({getPropertyValue: () => 'blue'}));
    vi.stubGlobal('document', {createElement: () => ({style: {}, remove: vi.fn()})});
    vi.stubGlobal('requestAnimationFrame', () => 1);
    const rows = [{day: '2026-12-01', close: 10}, {day: '2026-12-02', close: 12}];
    const preview = {setData: vi.fn()};
    const chart = {
        chartElement: () => ({addEventListener, appendChild: vi.fn(), getBoundingClientRect: () => ({left: 0, top: 0})}),
        timeScale: () => ({coordinateToTime: (x: number) => rows[x].day, subscribeVisibleLogicalRangeChange: vi.fn()}),
        paneSize: () => ({width: 100, height: 100}),
        removeSeries: vi.fn(), subscribeCrosshairMove: vi.fn(), addSeries: vi.fn().mockReturnValueOnce(preview).mockReturnValue({setData: vi.fn()}),
    };
    const active = vi.fn();
    const ruler = attachChartRuler(chart as unknown as IChartApi, {} as ISeriesApi<'Line'>, rows, () => '', {rise: 'red', fall: 'blue'}, active);
    ruler.setEnabled(true);
    const click = (clientX: number) => {
        for (const name of ['pointerdown', 'click']) listeners.get(name)!({clientX, clientY: 1});
    };
    click(0);
    click(1);
    click(0);
    listeners.get('keydown')!({key: 'Escape'});
    expect(setMarkers.mock.lastCall?.[0]).toHaveLength(2);
    expect(preview.setData).toHaveBeenLastCalledWith([]);
    expect(active).toHaveBeenLastCalledWith(false);
    click(1);
    expect(active).toHaveBeenLastCalledWith(true);
    expect(setMarkers.mock.lastCall?.[0]).toHaveLength(3);
    expect(chart.addSeries).toHaveBeenCalledTimes(2);
    const saved = ruler.snapshot();
    expect(saved).toEqual([{start: {day: rows[0].day, value: 10}, end: {day: rows[1].day, value: 12}}]);
    ruler.clear();
    expect(ruler.snapshot()).toEqual([]);
    ruler.setRows([{day: '2026-11-30', close: 9}, ...rows]);
    ruler.restore(saved);
    expect(ruler.snapshot()).toEqual(saved);
    expect(setMarkers.mock.lastCall?.[0]).toHaveLength(2);
});
