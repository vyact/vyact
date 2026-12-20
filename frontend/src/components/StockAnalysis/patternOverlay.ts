import type {IChartApi, ISeriesApi, ISeriesPrimitive, IPrimitivePaneView} from 'lightweight-charts';
import type {DailyPrice} from '../../services/stockAnalysis';
import type {Pattern} from './chartPatterns';
import {analyzePatterns, LEVEL_STYLE, type RatedZone} from './levelStrength';

const TREND_COLORS = {
    dark: {inside: '#c3cbd9', ascending: '#47e3bf', descending: '#ffc35c'},
    light: {inside: '#566276', ascending: '#007c69', descending: '#a45b00'},
};

function getTrendColors() {
    return typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light'
        ? TREND_COLORS.light : TREND_COLORS.dark;
}

export function levelColor(role: RatedZone['role'], colors = getTrendColors()) {
    return role === 'inside' ? colors.inside : role === 'support' ? colors.ascending : colors.descending;
}

export function patternOverlay(chart: IChartApi, series: ISeriesApi<'Candlestick' | 'Line'>,
    bars: DailyPrice[], selected: Pattern[], rise: string, fall: string,
    analysis = analyzePatterns(bars, selected)): ISeriesPrimitive {
    const {zones, ranges, trends, marks} = analysis;
    const view: IPrimitivePaneView = {
        renderer: () => ({
            draw(target) {
                target.useMediaCoordinateSpace(({context: ctx, mediaSize}) => {
                    const scale = chart.timeScale();
                    const x = (index: number) => scale.timeToCoordinate(bars[index].day);
                    const y = (price: number) => series.priceToCoordinate(price);
                    const trendColors = getTrendColors();
                    ctx.save();
                    const horizontal = (left: number, right: number, height: number) => {
                        ctx.beginPath();
                        ctx.moveTo(left, height);
                        ctx.lineTo(right, height);
                        ctx.stroke();
                    };
                    ctx.save();
                    ctx.lineWidth = 1;
                    if (selected.includes('range')) for (const r of ranges) {
                        const left = x(r.index), right = x(r.end), top = y(r.top), bottom = y(r.bottom);
                        if (left === null || right === null || top === null || bottom === null || right < 0 || left > mediaSize.width) continue;
                        ctx.fillStyle = ctx.strokeStyle = '#9985ee';
                        ctx.globalAlpha = 0.14;
                        ctx.fillRect(left, top, right - left, bottom - top);
                        ctx.globalAlpha = 0.55;
                        ctx.setLineDash([3, 4]);
                        ctx.strokeRect(left, top, right - left, bottom - top);
                        horizontal(left, right, (top + bottom) / 2);
                        ctx.setLineDash([]);
                        ctx.globalAlpha = selected.includes('zones') ? 0.62 : 0.9;
                        horizontal(left, right, top);
                        horizontal(left, right, bottom);
                    }
                    for (const level of zones) {
                        const left = x(level.start), right = x(level.end), center = y(level.price);
                        const top = y(level.price + level.width), bottom = y(level.price - level.width);
                        const last = level.historical ? x(level.touches[level.touches.length - 1]) : right;
                        if (left === null || right === null || center === null || top === null || bottom === null ||
                            last === null || right < 0 || left > mediaSize.width) continue;
                        const style = LEVEL_STYLE[level.strength];
                        ctx.fillStyle = ctx.strokeStyle = levelColor(level.role, trendColors);
                        ctx.lineWidth = style.width;
                        ctx.setLineDash(style.dash);
                        ctx.globalAlpha = style.alpha;
                        ctx.fillRect(left, top, last - left, bottom - top);
                        ctx.globalAlpha = 0.45;
                        if (last < right) horizontal(last, right, center);
                        ctx.globalAlpha = 0.9;
                        horizontal(left, last, center);
                        if (level.historical && right - left < 16) continue;
                        for (const touch of level.historical ? level.touches : [level.end]) {
                            const position = x(touch);
                            if (position === null) continue;
                            ctx.beginPath();
                            ctx.arc(position, center, level.historical ? 1.6 : 2.5, 0, Math.PI * 2);
                            ctx.fill();
                        }
                    }
                    ctx.restore();
                    ctx.save();
                    ctx.lineCap = 'round';
                    if (selected.includes('trend')) for (const t of trends) {
                        const end = t.end;
                        const left = x(t.index), anchor = x(t.anchor), right = x(end);
                        const a = y(t.price), mid = y(t.price + t.slope * (t.anchor - t.index));
                        const b = y(t.price + t.slope * (end - t.index));
                        if (left === null || right === null || anchor === null || a === null || mid === null || b === null ||
                            right < 0 || left > mediaSize.width || right - left < 18) continue;
                        ctx.strokeStyle = t.high ? trendColors.descending : trendColors.ascending;
                        ctx.lineWidth = 1.6;
                        ctx.globalAlpha = 0.95;
                        ctx.setLineDash([]);
                        ctx.beginPath();
                        ctx.moveTo(left, a);
                        ctx.lineTo(anchor, mid);
                        ctx.stroke();
                        ctx.globalAlpha = 0.74;
                        ctx.setLineDash([4, 4]);
                        ctx.beginPath();
                        ctx.moveTo(anchor, mid);
                        ctx.lineTo(right, b);
                        ctx.stroke();
                    }
                    ctx.restore();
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
