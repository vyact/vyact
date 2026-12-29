import type {ChartInterval} from './chartData';

export const MAX_CHAT_IMAGE_DIMENSION = 2048;
const CHAT_IMAGE_MAX_BYTES = 1024 * 1024;
const CHAT_PNG_OPTIMIZATION_BUDGET_MS = 1800;

export interface ChartSnapshotContext {
    symbol: string;
    name: string;
    interval: ChartInterval | 'quarter';
    captured_at: string;
    comparison_mode?: 'price' | 'return';
    visible_from: string | null;
    visible_to: string | null;
    moving_averages: {period: number; color: string}[];
    indicators: {name: string; settings: Record<string, number>}[];
    comparisons: {symbol: string; name: string; shift: number}[];
}
export interface ChartSnapshot {canvas: HTMLCanvasElement; context: ChartSnapshotContext}

type QuotePart = {text: string; font: string; color: string; size: number; width: number};
type QuoteField = {average: boolean; parts: QuotePart[]};

export function layoutSnapshotQuote(fields: QuoteField[], width: number) {
    const labels: (QuotePart & {x: number; swatch: boolean})[] = [];
    const height = Math.max(0, ...fields.flatMap(field => field.parts.map(part => part.size + 10)));
    let x = 0;
    for (const {average, parts} of fields) {
        if (average) x += 26;
        parts.forEach((part, index) => {
            labels.push({...part, x, swatch: average && index === 0});
            x += part.width + 6;
        });
        x += 8;
    }
    const scale = Math.min(1, Math.max(1, width) / Math.max(1, x - 14));
    return {labels, height, scale};
}

// Reuse the chart's localized values and market-specific colors, even in tooltip mode.
function snapshotQuoteFields(context: CanvasRenderingContext2D, chart: Element | null) {
    const fields = chart?.querySelectorAll('.stock-snapshot-quote > dl > div');
    return Array.from(fields ?? [], field => {
        const average = field.classList.contains('stock-quote-average');
        const parts = Array.from(field.querySelectorAll('dt, dd, .stock-quote-change'), element => {
            // React may split percentages across text nodes. Exclude nested changes from dd.
            const text = Array.from(element.childNodes).filter(node => node.nodeType === Node.TEXT_NODE)
                .map(node => node.textContent).join('');
            const style = getComputedStyle(element);
            const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
            context.font = font;
            return {text, font, color: style.color, size: parseFloat(style.fontSize), width: context.measureText(text).width};
        });
        return {average, parts};
    });
}

export function addChartSnapshotHeading(source: HTMLCanvasElement, chartElement: HTMLElement, symbol: string, name: string) {
    const canvas = document.createElement('canvas');
    const scale = source.width / (chartElement.clientWidth || source.width || 1);
    const inset = 16;
    const width = source.width / scale;
    const chart = chartElement.closest('.stock-price-chart');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas_unavailable');
    const style = getComputedStyle(chartElement);
    const fontFamily = style.fontFamily || 'sans-serif';
    const fields = snapshotQuoteFields(context, chart);
    const rows = [true, false].map(average =>
        layoutSnapshotQuote(fields.filter(field => field.average === average), width - inset * 2));
    const headerHeight = Math.ceil((48 + rows.reduce((total, row) => total + row.height, 0)) * scale);
    canvas.width = source.width;
    canvas.height = source.height + headerHeight;
    const background = style.getPropertyValue('--bg').trim() || '#171717';
    const foreground = style.getPropertyValue('--text').trim() || '#ffffff';
    const accent = style.getPropertyValue('--accent').trim() || foreground;
    context.drawImage(source, 0, headerHeight);
    context.scale(scale, scale);
    context.fillStyle = background;
    context.fillRect(0, 0, source.width / scale, headerHeight / scale);
    context.textBaseline = 'middle';
    const center = 24;
    context.font = `600 12px ${fontFamily}`;
    const badgeWidth = context.measureText(symbol).width + 20;
    context.beginPath();
    context.roundRect(inset, center - 11, badgeWidth, 22, 11);
    context.fillStyle = accent;
    context.globalAlpha = 0.15;
    context.fill();
    context.globalAlpha = 1;
    context.fillStyle = foreground;
    context.fillText(symbol, inset + 10, center);

    const nameLeft = inset + badgeWidth + 10;
    const nameWidth = source.width / scale - nameLeft - inset;
    if (nameWidth > 0) {
        context.font = `700 16px ${fontFamily}`;
        context.fillText(name, nameLeft, center, nameWidth);
    }
    let top = 42;
    for (const row of rows) {
        context.save();
        context.translate(inset, top + row.height / 2);
        context.scale(row.scale, row.scale);
        for (const label of row.labels) {
            context.font = label.font;
            context.fillStyle = label.color;
            if (label.swatch) context.fillRect(label.x - 26, -2, 20, 4);
            context.fillText(label.text, label.x, 0);
        }
        context.restore();
        top += row.height;
    }
    return canvas;
}

export function drawChartIndicatorLegends(canvas: HTMLCanvasElement, chartElement: HTMLElement) {
    const legends = chartElement.querySelectorAll<HTMLElement>('.stock-indicator-legend');
    if (!legends.length) return;
    const bounds = chartElement.getBoundingClientRect();
    const context = canvas.getContext('2d');
    if (!context || !bounds.width || !bounds.height) return;

    // Chart screenshots use bitmap pixels, while legend positions use CSS pixels.
    context.save();
    context.scale(canvas.width / bounds.width, canvas.height / bounds.height);
    for (const legend of legends) {
        const {left, top, width, height} = legend.getBoundingClientRect();
        if (!width || !height) continue;
        const style = getComputedStyle(legend);
        context.save();
        context.beginPath();
        context.roundRect(left - bounds.left, top - bounds.top, width, height, parseFloat(style.borderRadius) || 0);
        context.fillStyle = style.backgroundColor;
        context.fill();
        context.clip();
        context.textAlign = 'left';
        context.textBaseline = 'middle';
        for (const label of legend.querySelectorAll<HTMLElement>(':scope > strong, :scope > span')) {
            const labelBounds = label.getBoundingClientRect();
            const labelStyle = getComputedStyle(label);
            context.fillStyle = labelStyle.color;
            context.font = `${labelStyle.fontWeight} ${labelStyle.fontSize} ${labelStyle.fontFamily}`;
            context.fillText(label.textContent ?? '', labelBounds.left - bounds.left,
                labelBounds.top - bounds.top + labelBounds.height / 2);
        }
        context.restore();
    }
    context.restore();
}

export function chartSnapshotPng(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('capture_failed')), 'image/png');
    });
}

function optimizeChatPng(png: Blob, timeBudget: number): Promise<Blob> {
    if (timeBudget <= 0) return Promise.resolve(png);
    return new Promise(resolve => {
        let worker: Worker;
        try {
            worker = new Worker(new URL('./chatPngOptimizer.worker.ts', import.meta.url), {type: 'module'});
        } catch {
            resolve(png);
            return;
        }
        const finish = (result: Blob) => {
            window.clearTimeout(timeout);
            worker.terminate();
            resolve(result);
        };
        const timeout = window.setTimeout(() => finish(png), timeBudget);
        worker.onmessage = ({data}: MessageEvent<Blob>) => {
            finish(data instanceof Blob && data.size > 0 && data.size < png.size ? data : png);
        };
        worker.onerror = () => finish(png);
        worker.postMessage(png);
    });
}

export async function chatSnapshotPng(source: HTMLCanvasElement): Promise<Blob> {
    const originalDimension = Math.max(source.width, source.height);
    let dimension = Math.min(originalDimension, MAX_CHAT_IMAGE_DIMENSION);
    const optimizeUntil = performance.now() + CHAT_PNG_OPTIMIZATION_BUDGET_MS;
    for (;;) {
        let output = source;
        if (dimension < originalDimension) {
            const scale = dimension / originalDimension;
            output = document.createElement('canvas');
            output.width = Math.max(1, Math.round(source.width * scale));
            output.height = Math.max(1, Math.round(source.height * scale));
            const context = output.getContext('2d');
            if (!context) throw new Error('capture_failed');
            context.imageSmoothingQuality = 'high';
            context.drawImage(source, 0, 0, output.width, output.height);
        }

        const encoded = await chartSnapshotPng(output);
        const png = await optimizeChatPng(encoded, optimizeUntil - performance.now());
        if (png.size <= CHAT_IMAGE_MAX_BYTES) return png;
        if (dimension <= 1) throw new Error('capture_failed');

        const scale = Math.min(0.85, Math.sqrt(CHAT_IMAGE_MAX_BYTES / png.size));
        dimension = Math.max(1, Math.floor(dimension * scale));
    }
}
