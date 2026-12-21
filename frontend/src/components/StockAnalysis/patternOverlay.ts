import {getPatternColors, patternColors} from './patternColors';
import type {IChartApi, ISeriesApi, ISeriesPrimitive, IPrimitivePaneView} from 'lightweight-charts';
import type {DailyPrice} from '../../services/stockAnalysis';
import type {Pattern} from './chartPatterns';
import {analyzePatterns, LEVEL_STYLE, type RatedZone} from './levelStrength';

export function levelColor(role: RatedZone['role'], colors = getPatternColors()) {
    return role === 'inside' ? colors.inside : role === 'support' ? colors.ascending : colors.descending;
}

export function patternOverlay(chart: IChartApi, series: ISeriesApi<'Candlestick' | 'Line'>,
    bars: DailyPrice[], selected: Pattern[],
    analysis = analyzePatterns(bars, selected)): ISeriesPrimitive {
    const {zones, ranges, trends} = analysis;
    const view: IPrimitivePaneView = {
        renderer: () => ({
            draw(target) {
                target.useMediaCoordinateSpace(({context: ctx, mediaSize}) => {
                    const scale = chart.timeScale();
                    const x = (index: number) => scale.timeToCoordinate(bars[index].day);
                    const y = (price: number) => series.priceToCoordinate(price);
                    const trendColors = getPatternColors();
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
                        ctx.fillStyle = ctx.strokeStyle = trendColors.range;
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
                    for (const {kind, path, neckline, breakout} of analysis.bottoms) {
                        const points = path.map(p => ({x: x(p.index), y: y(p.price)}));
                        const last = points[points.length - 1];
                        const neck = y(neckline[1].price);
                        if (last.x === null || last.y === null || neck === null || last.x < 0 ||
                            (points[0].x ?? Infinity) > mediaSize.width || last.x - (points[1].x ?? last.x) < 20 ||
                            points.some(p => p.x === null || p.y === null)) continue;
                        ctx.save();
                        const light = trendColors === patternColors.light;
                        const outline = light ? '#fff' : '#111318';
                        const color = trendColors[kind];
                        ctx.fillStyle = color;
                        ctx.lineJoin = 'round';
                        const strokePattern = (width: number) => {
                            ctx.strokeStyle = outline;
                            ctx.lineWidth = width + 2;
                            ctx.stroke();
                            ctx.strokeStyle = color;
                            ctx.lineWidth = width;
                            ctx.stroke();
                        };
                        ctx.setLineDash(breakout ? [] : [5, 3]);
                        ctx.beginPath();
                        for (const point of points) ctx.lineTo(point.x!, point.y!);
                        strokePattern(2.6);
                        ctx.setLineDash([4, 3]);
                        ctx.beginPath();
                        ctx.moveTo(points[2].x!, points[2].y!);
                        ctx.lineTo(last.x, neck);
                        strokePattern(1.8);
                        ctx.setLineDash([]);
                        ctx.beginPath();
                        ctx.arc(last.x, last.y, 4, 0, 2 * Math.PI);
                        if (breakout) {
                            ctx.strokeStyle = outline;
                            ctx.stroke();
                            ctx.fill();
                        } else {
                            strokePattern(2);
                            ctx.font = '600 12px system-ui';
                            ctx.textAlign = 'right';
                            const price = series.priceFormatter().format(neckline[1].price);
                            ctx.strokeStyle = outline;
                            ctx.lineWidth = 3;
                            ctx.strokeText(price, last.x - 5, neck - 7);
                            ctx.fillText(price, last.x - 5, neck - 7);
                        }
                        ctx.restore();
                    }
                    ctx.restore();
                });
            },
        }),
    };
    return {attached: ({requestUpdate}) => requestUpdate(), paneViews: () => [view]};
}
