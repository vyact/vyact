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

// Keep the label, value and percentage together when wrapping the header.
export function layoutSnapshotQuote(fields: QuotePart[][], width: number) {
    const labels: (QuotePart & {x: number; y: number})[] = [];
    const lineHeight = Math.max(0, ...fields.flat().map(part => part.size + 10));
    let x = 0;
    let y = 0;
    for (const parts of fields) {
        const fieldWidth = parts.reduce((sum, part) => sum + part.width + 6, 0) - 6;
        if (x && x + fieldWidth > width) {
            y += lineHeight;
            x = 0;
        }
        for (const part of parts) {
            labels.push({...part, x, y: y + lineHeight / 2});
            x += part.width + 6;
        }
        x += 8;
    }
    return {labels, height: y + lineHeight};
}

// Reuse the chart's localized values and market-specific colors, even in tooltip mode.
function snapshotQuoteFields(context: CanvasRenderingContext2D, chart: Element | null) {
    const fields = chart?.querySelectorAll('.stock-snapshot-quote > dl > div');
    return Array.from(fields ?? [], field =>
        Array.from(field.querySelectorAll('dt, dd, .stock-quote-change'), element => {
            // The percentage inside dd is a separate, colored label.
            const text = element.firstChild?.textContent ?? '';
            const style = getComputedStyle(element);
            const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
            context.font = font;
            return {text, font, color: style.color, size: parseFloat(style.fontSize), width: context.measureText(text).width};
        }));
}

export function addChartSnapshotHeading(source: HTMLCanvasElement, chartElement: HTMLElement, symbol: string, name: string) {
    const canvas = document.createElement('canvas');
    const scale = source.width / (chartElement.clientWidth || source.width || 1);
    const inset = 16;
    const width = source.width / scale;
    const chart = chartElement.closest('.stock-price-chart');
    const swatches = chart?.querySelectorAll<HTMLElement>('.stock-chart-ma-legend i');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas_unavailable');
    const style = getComputedStyle(chartElement);
    const fontFamily = style.fontFamily || 'sans-serif';
    const legendFont = `600 13px ${fontFamily}`;
    const labelOffset = 26;
    const legendGap = 12;
    context.font = legendFont;
    let nextX = inset;
    let row = 0;
    const legend = Array.from(swatches ?? [], swatch => {
        const label = swatch.parentElement?.textContent ?? '';
        const itemWidth = labelOffset + context.measureText(label).width;
        if (nextX > inset && nextX + itemWidth > width - inset) {
            nextX = inset;
            row++;
        }
        const x = nextX;
        nextX += itemWidth + legendGap;
        return {swatch, label, x, y: 52 + row * 24};
    });
    const quoteTop = 48 + (legend.length ? row + 1 : 0) * 24;
    const quote = layoutSnapshotQuote(snapshotQuoteFields(context, chart), width - inset * 2);
    const headerHeight = Math.ceil((quoteTop + quote.height + (quote.height ? 6 : 0)) * scale);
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
    context.font = legendFont;
    legend.forEach(({swatch, label, x, y}) => {
        context.fillStyle = getComputedStyle(swatch).backgroundColor;
        context.fillRect(x, y - 2, 20, 4);
        context.fillStyle = foreground;
        context.fillText(label, x + labelOffset, y);
    });
    for (const label of quote.labels) {
        context.font = label.font;
        context.fillStyle = label.color;
        context.fillText(label.text, inset + label.x, quoteTop + label.y);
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
