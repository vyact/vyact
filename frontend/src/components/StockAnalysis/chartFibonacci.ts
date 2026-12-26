const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 0.886, 1];

export function fibonacciLevels(start: number, end: number) {
    return ratios.map(ratio => ({ratio, price: ratio === 1 ? start : end + (start - end) * ratio}));
}

type Anchor = {x: number; value: number};

export function drawFibonacci(ctx: CanvasRenderingContext2D, size: {width: number; height: number},
    a: Anchor, b: Anchor, yFor: (price: number) => number | null, format: (price: number) => string,
    color: string, background: string) {
    const left = Math.min(a.x, b.x);
    const y1 = yFor(a.value), y2 = yFor(b.value);
    if (left >= size.width || y1 == null || y2 == null) return;
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.globalAlpha = 0.06;
    ctx.fillRect(left, y1, size.width - left, y2 - y1);
    ctx.globalAlpha = 0.65;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(a.x, y1);
    ctx.lineTo(b.x, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = '11px system-ui';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const labels: number[] = [];
    for (const {ratio, price} of fibonacciLevels(a.value, b.value)) {
        const y = yFor(price);
        if (y == null || y < 0 || y > size.height) continue;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(size.width, y);
        ctx.stroke();
        const top = y < 16 ? y + 9 : y - 9;
        if (labels.some(previous => Math.abs(previous - top) < 15)) continue;
        labels.push(top);
        const text = `${ratio} (${format(price)})`;
        const width = ctx.measureText(text).width;
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = background;
        ctx.fillRect(size.width - width - 9, top - 7, width + 6, 14);
        ctx.fillStyle = color;
        ctx.fillText(text, size.width - 6, top);
    }
    ctx.restore();
}
