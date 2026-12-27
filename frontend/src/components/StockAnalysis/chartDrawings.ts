import {type ISeriesPrimitive, type IPrimitivePaneView, type IChartApi, type ISeriesApi, type IPriceLine, type MouseEventParams} from 'lightweight-charts';
import {drawFibonacci, type FibonacciSegment} from './chartFibonacci';
import {chartDay, type ChartToolRow} from './chartRuler';

export type DrawingMode = 'horizontal' | 'trend' | 'swing' | 'fibonacci' | null;
export type DrawingPoint = {day: string; value: number};
export type Drawing = {kind: 'horizontal'; value: number} | {kind: 'trend' | 'swing' | 'fibonacci'; start: DrawingPoint; end: DrawingPoint};
const MAX_DRAWINGS = 100;

export function attachChartDrawings<T extends 'Candlestick' | 'Line'>(chart: IChartApi, series: ISeriesApi<T>, initialRows: ChartToolRow[], onDrawingChange?: (active: boolean) => void, locale?: string, fibonacci?: {rise: string; fall: string; baseLabel: string}) {
    let drawings: Drawing[] = [];
    let rows = initialRows;
    let mode: DrawingMode = null;
    let start: DrawingPoint | undefined;
    let updating = false;
    let snapField: 'high' | 'low' | 'open' | 'close' | undefined;
    const snapFields = {KeyH: 'high', KeyL: 'low', KeyO: 'open', KeyC: 'close'} as const;
    const element = chart.chartElement();
    const color = getComputedStyle(element).getPropertyValue('--warn').trim() || '#f59e0b';
    const levels: IPriceLine[] = [];
    type Segment = {time: string; value: number}[];
    const trends: Segment[] = [];
    const swings: Segment[] = [];
    const retracements: Segment[] = [];
    const labelFont = '11px system-ui';
    const labelInset = 6;
    const labelOffset = 11;
    const percent = new Intl.NumberFormat(locale, {
        style: 'percent', signDisplay: 'always', maximumFractionDigits: 2,
    });
    const fibonacciPercent = new Intl.NumberFormat(locale, {
        style: 'percent', signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2,
    });
    let preview: Segment = [];
    let redraw: (() => void) | undefined;
    const swingTarget = (a: number, b: number) => a + (a - b);
    const view: IPrimitivePaneView = {
        zOrder: () => retracements.length || mode === 'fibonacci' ? 'top' : 'normal',
        renderer: () => ({
            draw(target) {
                target.useMediaCoordinateSpace(({context, mediaSize}) => {
                    context.save();
                    context.strokeStyle = color;
                    context.lineWidth = 2;
                    const drawTrend = ([left, right]: Segment) => {
                        if (!left || !right) return;
                        const scale = chart.timeScale();
                        const x1 = scale.timeToCoordinate(left.time), x2 = scale.timeToCoordinate(right.time);
                        const y1 = series.priceToCoordinate(left.value), y2 = series.priceToCoordinate(right.value);
                        if (x1 === null || x2 === null || y1 === null || y2 === null || x2 <= x1) return;
                        context.setLineDash([]);
                        context.beginPath();
                        context.moveTo(x1, y1);
                        context.lineTo(x2, y2);
                        context.stroke();
                        if (x2 >= mediaSize.width) return;
                        const slope = (y2 - y1) / (x2 - x1);
                        context.setLineDash([6, 4]);
                        context.beginPath();
                        context.moveTo(x2, y2);
                        context.lineTo(mediaSize.width, y2 + slope * (mediaSize.width - x2));
                        context.stroke();
                    };
                    trends.forEach(drawTrend);
                    const drawSwing = ([a, b]: Segment) => {
                        if (!a || !b) return;
                        const scale = chart.timeScale();
                        const x = scale.timeToCoordinate(b.time);
                        const yA = series.priceToCoordinate(a.value), yB = series.priceToCoordinate(b.value);
                        const delta = a.value - b.value;
                        const target = swingTarget(a.value, b.value);
                        const yC = series.priceToCoordinate(target);
                        if (x === null || yA === null || yB === null || yC === null) return;
                        const {width, height} = mediaSize;
                        if (x > width) return;
                        const format = (value: number) => series.priceFormatter().format(value);
                        const line = (x: number, y: number, endX: number, endY: number) => {
                            context.beginPath();
                            context.moveTo(x, y);
                            context.lineTo(endX, endY);
                            context.stroke();
                        };
                        context.setLineDash([]);
                        line(x, yA, x, yB);
                        line(x, yA, width, yA);
                        context.setLineDash([6, 4]);
                        line(x, yA, x, yC);
                        line(x, yC, width, yC);
                        context.fillStyle = color;
                        context.textBaseline = 'middle';
                        context.textAlign = 'right';
                        const right = width - labelInset;
                        const offset = Math.sign(delta) * labelOffset;
                        const label = (name: string, price: number, base: number, lineY: number) => {
                            const y = Math.max(labelOffset, Math.min(height - labelOffset, lineY - offset));
                            const rate = `(${percent.format(delta / base)})`;
                            context.font = labelFont;
                            const priceRight = right - context.measureText(rate).width - 4;
                            context.fillText(rate, right, y);
                            context.font = `600 ${labelFont}`;
                            context.fillText(`${name} ${format(price)}`, priceRight, y);
                        };
                        if (x >= 0) label('A', a.value, b.value, yA);
                        label('B', target, a.value, yC);
                    };
                    swings.forEach(drawSwing);
                    if (mode === 'swing') drawSwing(preview);
                    else if (mode !== 'fibonacci') drawTrend(preview);
                    const segments: FibonacciSegment[] = [];
                    const collect = ([a, b]: Segment) => {
                        if (!a || !b) return;
                        const scale = chart.timeScale();
                        const x1 = scale.timeToCoordinate(a.time), x2 = scale.timeToCoordinate(b.time);
                        const latest = rows[rows.length - 1]?.day;
                        if (x1 != null && x2 != null) segments.push([
                            {x: x1, value: a.value, latest: a.time === latest},
                            {x: x2, value: b.value, latest: b.time === latest},
                        ]);
                    };
                    retracements.forEach(collect);
                    if (mode === 'fibonacci') collect(preview);
                    if (segments.length) {
                        const style = getComputedStyle(element);
                        const lastClose = rows[rows.length - 1]?.close;
                        drawFibonacci(context, mediaSize, segments,
                            price => series.priceToCoordinate(price), price => series.priceFormatter().format(price),
                            style.getPropertyValue('--text').trim() || style.color, style.getPropertyValue('--surface').trim() || '#222',
                            fibonacci && Number.isFinite(lastClose) && lastClose > 0
                                ? {...fibonacci, lastClose, percent: fibonacciPercent} : undefined);
                    }
                    context.restore();
                });
            },
        }),
    };
    const primitive: ISeriesPrimitive = {
        attached({requestUpdate}) {redraw = requestUpdate;},
        autoscaleInfo() {
            const prices = swings.flatMap(([a, b]) => a && b ? [b.value, swingTarget(a.value, b.value)] : []);
            return prices.length ? {priceRange: {minValue: Math.min(...prices), maxValue: Math.max(...prices)}} : null;
        },
        paneViews: () => [view],
    };
    series.attachPrimitive(primitive);
    const setPreview = (segment: Segment) => {
        preview = segment;
        redraw?.();
    };
    const mappedDay = (day: string) => {
        if (!rows.length || day < rows[0].day) return undefined;
        for (let index = rows.length - 1; index >= 0; index--) if (rows[index].day <= day) return rows[index].day;
    };
    const points = (first: DrawingPoint, last: DrawingPoint, kind: DrawingMode) => {
        if (kind === 'swing') {
            // B is the first click. A is the second price, projected on B's vertical axis.
            const time = mappedDay(first.day);
            return time ? [{time, value: last.value}, {time, value: first.value}] : [];
        }
        const from = mappedDay(first.day), to = mappedDay(last.day);
        if (!from || !to) return [];
        // Retracement direction follows click order, even when drawn right to left.
        if (kind === 'fibonacci') return [{time: from, value: first.value}, {time: to, value: last.value}];
        if (from === to) return [];
        return [{time: from, value: first.value}, {time: to, value: last.value}].sort((a, b) => a.time.localeCompare(b.time));
    };
    const render = () => {
        trends.length = 0;
        swings.length = 0;
        retracements.length = 0;
        levels.splice(0).forEach(line => series.removePriceLine(line));
        drawings.forEach(drawing => {
            if (drawing.kind === 'horizontal') levels.push(series.createPriceLine({price: drawing.value, color, lineWidth: 2, lineStyle: 0, axisLabelVisible: true, title: ''}));
            else if (drawing.kind === 'swing') swings.push(points(drawing.start, drawing.end, drawing.kind));
            else if (drawing.kind === 'fibonacci') retracements.push(points(drawing.start, drawing.end, drawing.kind));
            else trends.push(points(drawing.start, drawing.end, drawing.kind));
        });
        redraw?.();
    };
    const getPoint = (x: number, y: number): DrawingPoint | undefined => {
        const pane = chart.paneSize(0);
        if (x < 0 || y < 0 || x >= pane.width || y >= pane.height) return;
        const day = chartDay(chart.timeScale().coordinateToTime(x) ?? undefined);
        const field = snapField ?? (mode === 'trend' || (mode === 'swing' && !start) ? 'close' : undefined);
        const row = field ? rows.find(row => row.day === day) : undefined;
        const value = field ? (row?.[field] ?? row?.close) : series.coordinateToPrice(y);
        if (day && value !== null && value !== undefined && Number.isFinite(value)) return {day, value};
    };
    const validEnd = (first: DrawingPoint, last: DrawingPoint) => mode === 'swing'
        ? first.value > 0 && last.value > 0 && first.value !== last.value && swingTarget(last.value, first.value) > 0
        : mode === 'fibonacci' ? first.value !== last.value : first.day !== last.day;
    let pointer: {x: number; y: number} | undefined;
    const down = (event: PointerEvent) => {pointer = {x: event.clientX, y: event.clientY};};
    const click = (event: MouseEvent) => {
        if (!mode || !pointer || Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 5) return;
        const bounds = element.getBoundingClientRect();
        const point = getPoint(event.clientX - bounds.left, event.clientY - bounds.top);
        if (!point || (mode === 'swing' && point.value <= 0)) return;
        if (mode === 'horizontal') drawings.push({kind: 'horizontal', value: point.value});
        else if (!start) {start = point; onDrawingChange?.(true); return;}
        else {
            if (!validEnd(start, point)) return;
            drawings.push({kind: mode, start, end: point});
            start = undefined;
            onDrawingChange?.(false);
        }
        drawings = drawings.slice(-MAX_DRAWINGS);
        setPreview([]); render();
    };
    let hoverPoint: {x: number; y: number} | undefined;
    const updatePreview = () => {
        if (!mode || updating) return;
        updating = true;
        try {
            const end = hoverPoint ? getPoint(hoverPoint.x, hoverPoint.y) : undefined;
            if (!end) return setPreview([]);
            chart.setCrosshairPosition(end.value, end.day, series);
            if (start) setPreview(validEnd(start, end) ? points(start, end, mode) : []);
        } finally {updating = false;}
    };
    const move = (event: MouseEventParams) => {
        if (updating) return;
        if (event.paneIndex !== 0 || !event.point) return;
        updatePreview();
    };
    const pointerMove = (event: MouseEvent) => {
        const bounds = element.getBoundingClientRect();
        hoverPoint = {x: event.clientX - bounds.left, y: event.clientY - bounds.top};
        updatePreview();
    };
    const pointerLeave = () => {hoverPoint = undefined; if (start) setPreview([]);};
    const cancel = () => {start = undefined; onDrawingChange?.(false); setPreview([]);};
    const resetSnap = () => {snapField = undefined; updatePreview();};
    const keydown = (event: KeyboardEvent) => {
        if (!mode || event.metaKey || event.ctrlKey || event.altKey || event.isComposing ||
            (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"], .app-modal-overlay'))) return;
        if (event.key === 'Escape') cancel();
        if (!event.repeat && event.code in snapFields) {
            snapField = snapFields[event.code as keyof typeof snapFields];
            updatePreview();
        }
    };
    const keyup = (event: KeyboardEvent) => {
        if (event.code in snapFields && snapField === snapFields[event.code as keyof typeof snapFields]) resetSnap();
    };
    element.addEventListener('mousemove', pointerMove, true);
    element.addEventListener('mouseleave', pointerLeave);
    element.addEventListener('pointerdown', down);
    element.addEventListener('click', click);
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    window.addEventListener('blur', resetSnap);
    chart.subscribeCrosshairMove(move);
    return {
        setMode(value: DrawingMode) {
            if (mode === value) return;
            mode = value;
            cancel();
            resetSnap();
        },
        setRows(value: ChartToolRow[]) {
            rows = value;
            if (start && !rows.some(row => row.day === start?.day)) cancel();
            else if (start) updatePreview();
            render();
        },
        snapshot: () => drawings.slice(),
        restore(value: Drawing[]) {
            cancel();
            drawings = value.slice(-MAX_DRAWINGS);
            render();
        },
        undo() {cancel(); drawings.pop(); render();},
        clear() {cancel(); drawings = []; render();},
        dispose() {
            onDrawingChange?.(false);
            element.removeEventListener('mousemove', pointerMove, true);
            element.removeEventListener('mouseleave', pointerLeave);
            element.removeEventListener('pointerdown', down); element.removeEventListener('click', click);
            window.removeEventListener('keydown', keydown);
            window.removeEventListener('keyup', keyup);
            window.removeEventListener('blur', resetSnap);
            chart.unsubscribeCrosshairMove(move);
            series.detachPrimitive(primitive);
        },
    };
}
