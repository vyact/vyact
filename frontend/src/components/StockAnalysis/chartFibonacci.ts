const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 0.886, 1];

export function fibonacciLevels(start: number, end: number) {
    return ratios.map(ratio => ({ratio, price: ratio === 1 ? start : end + (start - end) * ratio}));
}

type Anchor = {x: number; value: number; latest: boolean};

export type FibonacciSegment = [Anchor, Anchor];

// Keep the latest candle clear. For historical drawings, share the displacement in both directions.
export function fibonacciLabelPositions(lines: number[], height: number, hasBase: boolean, preferAbove = false) {
    const first = hasBase ? 26 : 8;
    const last = height - 8;
    const gap = 16;
    const capacity = Math.max(0, Math.floor((last - first) / gap) + 1);
    const count = Math.min(lines.length, capacity);
    const positions = Array.from({length: count}, (_, i) => ({
        index: count === lines.length || count === 1 ? i : Math.round(i * (lines.length - 1) / (count - 1)),
        top: 0,
    }));
    let lower = first;
    for (const [i, item] of positions.entries()) {
        item.top = Math.min(last - (count - 1 - i) * gap, Math.max(lines[item.index] - 9, lower));
        lower = item.top + gap;
    }
    let upper = last;
    for (let i = count - 1; i >= 0; i--) {
        const item = positions[i];
        const upward = Math.max(first + i * gap, Math.min(lines[item.index] - 9, upper));
        item.top = preferAbove ? upward : (item.top + upward) / 2;
        upper = upward - gap;
    }
    return positions;
}

export function drawFibonacci(ctx: CanvasRenderingContext2D, size: {width: number; height: number},
    segments: FibonacciSegment[], yFor: (price: number) => number | null, format: (price: number) => string,
    color: string, background: string,
    base?: {lastClose: number; percent: Intl.NumberFormat; rise: string; fall: string; baseLabel: string}) {
    let preferAbove = false;
    const levels: {y: number; text: string; rate: string; rateColor: string}[] = [];
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = ctx.fillStyle = color;
    for (const [a, b] of segments) {
        const left = Math.min(a.x, b.x);
        const y1 = yFor(a.value), y2 = yFor(b.value);
        if (left >= size.width || y1 == null || y2 == null) continue;
        preferAbove ||= a.latest || b.latest;
        ctx.globalAlpha = 0.06;
        ctx.fillRect(left, y1, size.width - left, y2 - y1);
        ctx.globalAlpha = 0.65;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(a.x, y1);
        ctx.lineTo(b.x, y2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.55;
        for (const {ratio, price} of fibonacciLevels(a.value, b.value)) {
            const y = yFor(price);
            if (y == null || y < 0 || y > size.height) continue;
            ctx.beginPath();
            ctx.moveTo(left, y);
            ctx.lineTo(size.width, y);
            ctx.stroke();
            const delta = base ? price - base.lastClose : 0;
            const rate = base ? base.percent.format(delta / base.lastClose) : '';
            const rateColor = base && delta ? (delta > 0 ? base.rise : base.fall) : color;
            levels.push({y, text: `${ratio} (${format(price)})`, rate, rateColor});
        }
    }

    ctx.font = '11px system-ui';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = 1;
    const rateWidth = Math.max(0, ...levels.map(level => ctx.measureText(level.rate).width));
    const right = size.width - 6;
    const columnWidth = Math.max(0, ...levels.map(level => ctx.measureText(level.text).width)) + (base ? rateWidth + 6 : 0);
    const label = (text: string, y: number, rate = '', rateColor = color) => {
        const offset = rate ? rateWidth + 6 : 0;
        const width = Math.max(columnWidth, ctx.measureText(text).width + offset);
        ctx.fillStyle = background;
        ctx.fillRect(right - width - 3, y - 7, width + 6, 14);
        ctx.fillStyle = color;
        ctx.fillText(text, right - offset, y);
        if (rate) {
            ctx.fillStyle = rateColor;
            ctx.fillText(rate, right, y);
        }
    };
    levels.sort((a, b) => a.y - b.y);
    const positions = fibonacciLabelPositions(levels.map(level => level.y), size.height, !!base, preferAbove);
    const edge = right - columnWidth - 3;
    ctx.lineWidth = 0.75;
    ctx.globalAlpha = 0.46;
    ctx.beginPath();
    for (const {index, top} of positions) {
        const {y} = levels[index];
        if (Math.abs(top - (y - 9)) < 1) continue;
        ctx.moveTo(edge - 16, y);
        ctx.lineTo(edge, top);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (base && positions.length) {
        ctx.font = '600 11px system-ui';
        label(`${base.baseLabel} ${format(base.lastClose)}`, positions[0].top - 18);
        ctx.font = '11px system-ui';
    }
    for (const {index, top} of positions) {
        const {text, rate, rateColor} = levels[index];
        label(text, top, rate, rateColor);
    }
    ctx.restore();
}
