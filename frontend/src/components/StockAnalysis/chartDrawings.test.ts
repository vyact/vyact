import {afterEach, expect, it, vi} from 'vitest';
import type {IChartApi, ISeriesApi, ISeriesPrimitive} from 'lightweight-charts';
import type {DailyPrice} from '../../services/stockAnalysis';
import {attachChartDrawings} from './chartDrawings';
afterEach(() => vi.unstubAllGlobals());
function setup() {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value)});
    vi.stubGlobal('getComputedStyle', () => ({getPropertyValue: () => '#60a5fa'}));
    const keyboard = new Map<string, (event: object) => void>();
    vi.stubGlobal('Element', class {});
    vi.stubGlobal('window', {addEventListener: (name: string, callback: (event: object) => void) => keyboard.set(name, callback), removeEventListener: vi.fn()});
    const listeners = new Map<string, (event: {clientX: number; clientY: number}) => void>();
    const element = {addEventListener: (name: string, callback: (event: {clientX: number; clientY: number}) => void) => listeners.set(name, callback),
        removeEventListener: vi.fn(), getBoundingClientRect: () => ({left: 0, top: 0})};
    const chart = {chartElement: () => element,
        paneSize: () => ({width: 100, height: 100}), timeScale: () => ({coordinateToTime: (x: number) => x < 40 ? '2026-11-02' : '2026-11-03',
            timeToCoordinate: (day: string) => day === '2026-11-02' ? 20 : 60}),
        setCrosshairPosition: vi.fn(), subscribeCrosshairMove: vi.fn(), unsubscribeCrosshairMove: vi.fn()};
    const candles = {attachPrimitive: vi.fn<(primitive: ISeriesPrimitive) => void>(), priceToCoordinate: (price: number) => price / 10, detachPrimitive: vi.fn(),coordinateToPrice: (y: number) => y * 10, createPriceLine: vi.fn(() => ({})), removePriceLine: vi.fn()};
    const rows = [{day: '2026-11-02', close: 100, open: 100, high: 110, low: 90, volume: null}] as DailyPrice[];
    const attach = () => attachChartDrawings(chart as unknown as IChartApi, candles as unknown as ISeriesApi<'Candlestick'>, rows);
    return {attach, storage, keyboard, listeners, candles, chart};
}

it('keeps drawings temporary and supports undo', () => {
    const {attach, storage, keyboard, listeners, candles, chart} = setup();
    const drawing = attach(); drawing.setMode('horizontal');
    listeners.get('pointerdown')?.({clientX: 0, clientY: 25}); listeners.get('click')?.({clientX: 0, clientY: 25});
    expect(candles.createPriceLine).toHaveBeenLastCalledWith(expect.objectContaining({price: 250}));
    listeners.get('mousemove')?.({clientX: 0, clientY: 25});
    expect(chart.setCrosshairPosition).toHaveBeenLastCalledWith(250, '2026-11-02', candles);
    for (const [code, price] of [['KeyH', 110], ['KeyL', 90], ['KeyO', 100], ['KeyC', 100]] as const) {
        keyboard.get('keydown')?.({code});
        expect(chart.setCrosshairPosition).toHaveBeenLastCalledWith(price, '2026-11-02', candles);
        listeners.get('pointerdown')?.({clientX: 0, clientY: 25}); listeners.get('click')?.({clientX: 0, clientY: 25});
        expect(candles.createPriceLine).toHaveBeenLastCalledWith(expect.objectContaining({price}));
        keyboard.get('keyup')?.({code});
        expect(chart.setCrosshairPosition).toHaveBeenLastCalledWith(250, '2026-11-02', candles);
    }
    listeners.get('pointerdown')?.({clientX: 0, clientY: 25}); listeners.get('click')?.({clientX: 0, clientY: 25});
    expect(candles.createPriceLine).toHaveBeenLastCalledWith(expect.objectContaining({price: 250}));
    drawing.undo(); expect(candles.removePriceLine).toHaveBeenCalled();
    const lineCount = candles.createPriceLine.mock.calls.length;
    drawing.dispose(); attach();
    expect(candles.createPriceLine).toHaveBeenCalledTimes(lineCount);
    expect(storage.size).toBe(0);
});

it('extends a reverse-drawn trend to the right pane edge during preview and after confirmation', () => {
    const {attach, listeners, candles, keyboard, chart} = setup();
    const drawing = attach();
    const rows = [{day: '2026-11-02', close: 200, high: 300, low: 100, open: 150}, {day: '2026-11-03', close: 400}];
    drawing.setRows(rows);
    drawing.setMode('trend');
    const click = (clientX: number, clientY: number) => {
        listeners.get('pointerdown')?.({clientX, clientY});
        listeners.get('click')?.({clientX, clientY});
    };
    const [primitive] = candles.attachPrimitive.mock.calls[0];
    const renderer = primitive.paneViews!()[0].renderer()!;
    const paint = (width: number) => {
        const context = {save: vi.fn(), restore: vi.fn(), setLineDash: vi.fn(), beginPath: vi.fn(),
            moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn()};
        const frame = {context, mediaSize: {width}};
        renderer.draw({useMediaCoordinateSpace: (draw: (value: typeof frame) => void) => draw(frame)} as unknown as Parameters<typeof renderer.draw>[0]);
        return context;
    };
    click(60, 55);
    listeners.get('mousemove')?.({clientX: 20, clientY: 90});
    const keys = [['KeyH', 300], ['KeyL', 100], ['KeyO', 150], ['KeyC', 200]] as const;
    for (const [code, price] of keys) {
        keyboard.get('keydown')?.({code});
        keyboard.get('keyup')?.({code});
        keyboard.get('keydown')?.({code});
        keyboard.get('keydown')?.({code, repeat: true});
        drawing.setRows([...rows]);
        drawing.setMode('trend');
        expect(chart.setCrosshairPosition).toHaveBeenLastCalledWith(price, '2026-11-02', candles);
        expect(paint(100).moveTo.mock.calls[0]).toEqual([20, price / 10]);
        keyboard.get('keyup')?.({code});
        expect(chart.setCrosshairPosition).toHaveBeenLastCalledWith(200, '2026-11-02', candles);
        expect(paint(100).moveTo.mock.calls[0]).toEqual([20, 20]);
    }
    const preview = paint(100);
    expect(preview.setLineDash.mock.calls).toEqual([[[]], [[6, 4]]]);
    expect(preview.lineTo.mock.calls).toEqual([[60, 40], [100, 60]]);
    click(20, 90);
    expect(paint(140).lineTo.mock.calls).toEqual([[60, 40], [140, 80]]);
    drawing.undo();
    expect(paint(140).stroke).not.toHaveBeenCalled();
});
