import {afterEach, expect, it, vi} from 'vitest';
import type {IChartApi, ISeriesApi, ISeriesPrimitive, Logical} from 'lightweight-charts';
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
    const attach = () => attachChartDrawings(chart as unknown as IChartApi, candles as unknown as ISeriesApi<'Candlestick'>, rows, undefined, 'en', {rise: 'red', fall: 'blue', baseLabel: 'Last close'});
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

it.each([[16, 26, ['A 260 (+62.5%)', 'B 360 (+38.46%)']], [26, 16, ['A 160 (-38.46%)', 'B 60 (-62.5%)']]] as const)(
    'previews and commits a swing from %i to %i', (first, last, expected) => {
        const {attach, listeners, candles, keyboard, chart} = setup();
        Object.assign(candles, {priceFormatter: () => ({format: String})});
        const drawing = attach();
        drawing.setRows(['2026-11-02', '2026-11-03'].map((day, index) => ({day, close: index ? first * 10 : 200, high: 260, low: 160})));
        drawing.setMode('swing');
        const click = (clientX: number, clientY: number) => {
            listeners.get('pointerdown')?.({clientX, clientY});
            listeners.get('click')?.({clientX, clientY});
        };
        const primitive = candles.attachPrimitive.mock.calls[0][0];
        const renderer = primitive.paneViews!()[0].renderer()!;
        const paint = () => {
            const context = {save: vi.fn(), restore: vi.fn(), setLineDash: vi.fn(), beginPath: vi.fn(),
                moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(),
                measureText: () => ({width: 30})};
            const frame = {context, mediaSize: {width: 300, height: 100}};
            renderer.draw({useMediaCoordinateSpace: (draw: (value: typeof frame) => void) => draw(frame)} as unknown as Parameters<typeof renderer.draw>[0]);
            if (context.moveTo.mock.calls.length) {
                expect(context.moveTo.mock.calls[0]).toEqual([60, last]);
                expect(context.lineTo.mock.calls[0]).toEqual([60, first]);
                expect(context.lineTo.mock.calls[2]).toEqual([60, 2 * last - first]);
            }
            expect(context.fillRect).not.toHaveBeenCalled();
            const calls = context.fillText.mock.calls;
            if (!calls.length) return [];
            const offset = Math.sign(last - first) * 11;
            const yA = Math.max(11, last - offset);
            const yB = Math.max(11, 2 * last - first - offset);
            expect(calls.map(([, x, y]) => [x, y])).toEqual([[294, yA], [260, yA], [294, yB], [260, yB]]);
            return [calls[1][0] + ' ' + calls[0][0], calls[3][0] + ' ' + calls[2][0]];
        };
        listeners.get('mousemove')?.({clientX: 60, clientY: 44});
        expect(chart.setCrosshairPosition).toHaveBeenLastCalledWith(first * 10, '2026-11-03', expect.anything());
        click(60, 44);
        listeners.get('mousemove')?.({clientX: 60, clientY: last});
        expect(paint()).toEqual(expected);
        click(60, last);
        expect(paint()).toEqual(expected);
        drawing.undo();
        click(20, 44);
        keyboard.get('keydown')?.({key: 'Escape'});
        expect(paint()).toEqual([]);
        keyboard.get('keydown')?.({code: first > last ? 'KeyH' : 'KeyL'});
        click(60, 50);
        keyboard.get('keydown')?.({code: first > last ? 'KeyL' : 'KeyH'});
        click(20, 50);
        drawing.setMode(null);
        expect(paint()).toEqual(expected);
        drawing.undo();
        expect(paint()).toEqual([]);
    });

it('starts at the candle close of 179100 even when pointing at 166940', () => {
    const {attach, listeners, candles, chart} = setup();
    candles.coordinateToPrice = y => y === 10 ? 166940 : 233183;
    const drawing = attach();
    drawing.setRows([{day: '2026-11-02', close: 179100}]);
    drawing.setMode('swing');
    listeners.get('mousemove')?.({clientX: 20, clientY: 10});
    expect(chart.setCrosshairPosition).toHaveBeenLastCalledWith(179100, '2026-11-02', candles);
    for (const clientY of [10, 30]) {
        listeners.get('pointerdown')?.({clientX: 20, clientY});
        listeners.get('click')?.({clientX: 20, clientY});
    }
    const primitive = candles.attachPrimitive.mock.calls[0][0];
    expect(primitive.autoscaleInfo?.(0 as Logical, 1 as Logical)).toEqual({priceRange: {minValue: 179100, maxValue: 287266}});
});

it('previews Fibonacci levels in click order and removes them on Escape or undo', () => {
    const {attach, candles, listeners, keyboard, chart} = setup();
    const drawing = attach();
    drawing.setRows([{day: '2026-11-02', close: 100}, {day: '2026-11-03', close: 200}]);
    drawing.setMode('fibonacci');
    Object.assign(candles, {priceToCoordinate: (price: number) => price / 2, priceFormatter: () => ({format: (value: number) => value.toFixed(2)})});
    const renderer = candles.attachPrimitive.mock.calls[0][0].paneViews!()[0].renderer()!;
    const points = new Map<string, [number, number]>();
    const colors = new Map<string, string>();
    const paint = () => {
        const context = {save: vi.fn(), restore: vi.fn(), setLineDash: vi.fn(), beginPath: vi.fn(),
            moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), fillRect: vi.fn(), fillStyle: '', fillText: vi.fn(function(this: {fillStyle: string}, text: string, x: number, y: number) {
                points.set(text, [x, y]);
                colors.set(text, this.fillStyle);
            }), measureText: (text: string) => ({width: text.length * 6})};
        const frame = {context, mediaSize: {width: 300, height: 500}};
        renderer.draw({useMediaCoordinateSpace: (callback: (frame: unknown) => void) => callback(frame)} as unknown as Parameters<typeof renderer.draw>[0]);
        return context.fillText.mock.calls.map(call => call[0]);
    };
    const click = (clientX: number, clientY: number) => {
        for (const name of ['pointerdown', 'click']) listeners.get(name)!({clientX, clientY});
    };
    click(60, 10);
    listeners.get('mousemove')!({clientX: 20, clientY: 90});
    expect(paint()).toEqual(expect.arrayContaining(['0.236 (711.20)', '+255.60%']));
    keyboard.get('keydown')!({key: 'Escape'});
    expect(paint()).toEqual([]);
    click(20, 90);
    click(60, 10);
    expect(paint()).toEqual(expect.arrayContaining(['0.236 (288.80)', '+44.40%']));
    drawing.setRows([{day: '2026-11-02', close: 100}, {day: '2026-11-03', close: 400}]);
    expect(paint()).toEqual(expect.arrayContaining(['0.236 (288.80)', '-27.80%']));
    drawing.undo();
    expect(paint()).toEqual([]);

    drawing.setRows([
        {day: '2026-11-02', low: 50, open: 100, close: 150, high: 200},
        {day: '2026-11-03', low: 700, open: 750, close: 800, high: 850},
    ]);
    const snap = (clientX: number, code: string, price: number, day: string) => {
        listeners.get('mousemove')!({clientX, clientY: 40});
        keyboard.get('keydown')!({code});
        expect(chart.setCrosshairPosition).toHaveBeenLastCalledWith(price, day, candles);
        click(clientX, 40);
        keyboard.get('keyup')!({code});
        expect(chart.setCrosshairPosition).toHaveBeenLastCalledWith(400, day, candles);
    };
    snap(20, 'KeyL', 50, '2026-11-02');
    snap(60, 'KeyH', 850, '2026-11-03');
    expect(paint()).toEqual(expect.arrayContaining(['Last close 800.00', '1 (50.00)', '-93.75%', '0 (850.00)', '+6.25%', '0.5 (450.00)', '-43.75%']));
    expect(points.get('1 (50.00)')![0]).toBe(points.get('0 (850.00)')![0]);
    expect(points.get('Last close 800.00')![1]).toBeLessThan(points.get('1 (50.00)')![1]);
    expect(colors.get('+6.25%')).toBe('red');
    expect(colors.get('-93.75%')).toBe('blue');
    drawing.undo();
    snap(60, 'KeyC', 800, '2026-11-03');
    snap(20, 'KeyO', 100, '2026-11-02');
    expect(paint()).toEqual(expect.arrayContaining(['1 (800.00)', '0.00%', '0 (100.00)', '-87.50%']));
});
