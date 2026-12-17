import {type ISeriesPrimitive, type IPrimitivePaneView, type IChartApi, type ISeriesApi, type IPriceLine, type MouseEventParams} from 'lightweight-charts';
import {chartDay, type ChartToolRow} from './chartRuler';

export type DrawingMode = 'horizontal' | 'trend' | null;
type DrawingPoint = {day: string; value: number};
type Drawing = {kind: 'horizontal'; value: number} | {kind: 'trend'; start: DrawingPoint; end: DrawingPoint};
const MAX_DRAWINGS = 100;

export function attachChartDrawings<T extends 'Candlestick' | 'Line'>(chart: IChartApi, series: ISeriesApi<T>, initialRows: ChartToolRow[], onDrawingChange?: (active: boolean) => void) {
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
    let preview: Segment = [];
    let redraw: (() => void) | undefined;
    const view: IPrimitivePaneView = {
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
                    drawTrend(preview);
                    context.restore();
                });
            },
        }),
    };
    const primitive: ISeriesPrimitive = {
        attached({requestUpdate}) {redraw = requestUpdate;},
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
    const points = (first: DrawingPoint, last: DrawingPoint) => {
        const from = mappedDay(first.day), to = mappedDay(last.day);
        if (!from || !to || from === to) return [];
        return [{time: from, value: first.value}, {time: to, value: last.value}].sort((a, b) => a.time.localeCompare(b.time));
    };
    const render = () => {
        trends.length = 0;
        levels.splice(0).forEach(line => series.removePriceLine(line));
        drawings.forEach(drawing => {
            if (drawing.kind === 'horizontal') levels.push(series.createPriceLine({price: drawing.value, color, lineWidth: 2, lineStyle: 0, axisLabelVisible: true, title: ''}));
            else trends.push(points(drawing.start, drawing.end));
        });
        redraw?.();
    };
    const getPoint = (x: number, y: number): DrawingPoint | undefined => {
        const pane = chart.paneSize(0);
        if (x < 0 || y < 0 || x >= pane.width || y >= pane.height) return;
        const day = chartDay(chart.timeScale().coordinateToTime(x) ?? undefined);
        const field = snapField ?? (mode === 'trend' ? 'close' : undefined);
        const row = field ? rows.find(row => row.day === day) : undefined;
        const value = field ? (row?.[field] ?? row?.close) : series.coordinateToPrice(y);
        if (day && value !== null && value !== undefined && Number.isFinite(value)) return {day, value};
    };
    let pointer: {x: number; y: number} | undefined;
    const down = (event: PointerEvent) => {pointer = {x: event.clientX, y: event.clientY};};
    const click = (event: MouseEvent) => {
        if (!mode || !pointer || Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 5) return;
        const bounds = element.getBoundingClientRect();
        const point = getPoint(event.clientX - bounds.left, event.clientY - bounds.top);
        if (!point) return;
        if (mode === 'horizontal') drawings.push({kind: 'horizontal', value: point.value});
        else if (!start) {start = point; onDrawingChange?.(true); return;}
        else {
            if (start.day === point.day) return;
            drawings.push({kind: 'trend', start, end: point});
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
            if (!end) return;
            chart.setCrosshairPosition(end.value, end.day, series);
            if (start) setPreview(points(start, end));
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
    const pointerLeave = () => {hoverPoint = undefined;};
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
