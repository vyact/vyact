import type {IChartApi, ISeriesApi, ISeriesPrimitive, IPrimitivePaneView} from 'lightweight-charts';
import type {DailyPrice} from '../../services/stockAnalysis';
import {detectPatterns, type Pattern} from './chartPatterns';

export function patternOverlay(chart: IChartApi, series: ISeriesApi<'Candlestick' | 'Line'>,
    bars: DailyPrice[], selected: Pattern[], rise: string, fall: string): ISeriesPrimitive {
    const {levels, ranges, trends, marks} = detectPatterns(bars);
    const view: IPrimitivePaneView = {
        renderer: () => ({
            draw(target) {
                target.useMediaCoordinateSpace(({context: ctx, mediaSize}) => {
                    const scale = chart.timeScale();
                    const x = (index: number) => scale.timeToCoordinate(bars[index].day);
                    const y = (price: number) => series.priceToCoordinate(price);
                    ctx.save();
                    const band = (start: number, end: number, top: number, bottom: number, color: string) => {
                        const left = x(start), right = x(end), a = y(top), b = y(bottom);
                        if (left === null || right === null || a === null || b === null || right < 0 || left > mediaSize.width) return;
                        ctx.fillStyle = ctx.strokeStyle = color;
                        ctx.globalAlpha = 0.12;
                        ctx.fillRect(left, a, right - left, b - a);
                        ctx.globalAlpha = 0.65;
                        ctx.strokeRect(left, a, right - left, b - a);
                        ctx.globalAlpha = 1;
                    };
                    if (selected.includes('range')) for (const r of ranges) band(r.index, r.end, r.top, r.bottom, '#9281ed');
                    if (selected.includes('zones')) for (const l of levels) {
                        band(l.index, l.end, l.price + l.width, l.price - l.width, l.high ? fall : rise);
                    }
                    if (selected.includes('trend')) for (const t of trends) {
                        const left = x(t.index), right = x(t.end), a = y(t.price), b = y(t.price + t.slope * (t.end - t.index));
                        if (left === null || right === null || a === null || b === null) continue;
                        ctx.strokeStyle = t.high ? fall : rise;
                        ctx.lineWidth = 1.5;
                        ctx.beginPath();
                        ctx.moveTo(left, a);
                        ctx.lineTo(right, b);
                        ctx.stroke();
                    }
                    for (const m of marks) {
                        if (!selected.includes(m.kind)) continue;
                        const left = x(m.index), top = y(m.price);
                        if (left === null || top === null || left < 0 || left > mediaSize.width) continue;
                        ctx.fillStyle = m.up ? rise : fall;
                        const sign = m.up ? 1 : -1;
                        ctx.beginPath();
                        if (m.kind === 'pivots') ctx.arc(left, top + sign * 4, 2.5, 0, Math.PI * 2);
                        else {
                            const triangle = m.kind !== 'retest';
                            const offset = m.kind === 'trendBreaks' ? 25 : 13;
                            const center = top + (triangle ? -sign : sign) * offset;
                            ctx.moveTo(left, center - 5 * sign);
                            ctx.lineTo(left + 5, center + (triangle ? 4 * sign : 0));
                            if (m.kind === 'retest') ctx.lineTo(left, center + 5 * sign);
                            ctx.lineTo(left - 5, center + (triangle ? 4 * sign : 0));
                        }
                        if (m.kind === 'trendBreaks') {
                            ctx.closePath();
                            ctx.strokeStyle = ctx.fillStyle;
                            ctx.lineWidth = 1.5;
                            ctx.stroke();
                        } else ctx.fill();
                    }
                    ctx.restore();
                });
            },
        }),
    };
    return {attached: ({requestUpdate}) => requestUpdate(), paneViews: () => [view]};
}
