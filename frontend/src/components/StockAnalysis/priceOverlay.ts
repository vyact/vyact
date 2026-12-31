import type {IChartApi, IPrimitivePaneView, ISeriesApi} from 'lightweight-charts';
import type {DailyPrice} from '../../services/stockAnalysis';
import type {PriceOverlay} from './overlayIndicators';

export const PROFILE_COLORS = {bar: '#579CC5', peak: '#F5B544', hover: '#70C5EB', current: '#9AF5FF'};

export function profileBarColor(volume: number, peak: number) {
    if (volume === peak) return PROFILE_COLORS.peak + 'a6';
    const opacity = 0.23 + 0.22 * (volume / peak);
    return PROFILE_COLORS.bar + Math.round(opacity * 255).toString(16);
}

type Bar = Pick<DailyPrice, 'low' | 'high' | 'volume'>;

export function volumeProfile(bars: Bar[], bins: number) {
    let low = Infinity, high = -Infinity;
    for (const bar of bars) {
        low = Math.min(low, bar.low);
        high = Math.max(high, bar.high);
    }
    if (!bars.length) return [];
    const step = (high - low) / bins;
    const rows = Array.from({length: step ? bins : 1}, (_, i) => ({
        low: low + i * step, high: i === bins - 1 ? high : low + (i + 1) * step, volume: 0,
    }));
    const index = (price: number) => step ? Math.min(bins - 1, Math.floor((price - low) / step)) : 0;
    for (const bar of bars) {
        if (!bar.volume || bar.volume < 0) continue;
        const span = bar.high - bar.low;
        const last = index(bar.high);
        for (let i = index(bar.low); i <= last; i++) {
            const row = rows[i];
            const overlap = Math.min(row.high, bar.high) - Math.max(row.low, bar.low);
            row.volume += bar.volume * (span ? Math.max(0, overlap) / span : 1);
        }
    }
    return rows;
}

type ProfileRow = ReturnType<typeof volumeProfile>[number];
export type ProfileHit = {top: number; height: number; width: number; chartWidth: number; isCurrent: boolean; row: ProfileRow};

export function profileAtPrice(rows: ProfileRow[], price: number) {
    return rows.find((row, i) => price >= row.low &&
        (price < row.high || (i === rows.length - 1 && price === row.high)));
}

export function profileAt(rectangles: ProfileHit[], x: number, y: number) {
    return rectangles.find(r => x >= 0 && x <= r.width && y >= r.top && y < r.top + r.height);
}

export function profileDetails(rows: ProfileRow[], hit: ProfileHit) {
    const total = rows.reduce((sum, row) => sum + row.volume, 0);
    return {...hit, share: hit.row.volume / total, count: rows.length,
        rank: 1 + rows.filter(row => row.volume > hit.row.volume).length};
}

export function roundNumbers(low: number, high: number, levels: number, precision: number) {
    const gap = Math.max((high - low) / levels, 10 ** -precision);
    const unit = 10 ** Math.floor(Math.log10(gap));
    const step = unit * ([1, 2, 5].find(n => n * unit >= gap) ?? 10);
    const first = Math.ceil(low / step - 1e-9);
    return Array.from({length: Math.max(0, Math.floor(high / step + 1e-9) - first + 1)}, (_, i) => Number(((first + i) * step).toFixed(precision)));
}

export function attachPriceOverlay(chart: IChartApi, series: ISeriesApi<'Candlestick' | 'Line'>, kind: PriceOverlay,
    bars: DailyPrice[], options: Record<string, number>, precision: number, locale?: string) {
    const format = new Intl.NumberFormat(locale, {maximumFractionDigits: precision});
    const scale = chart.timeScale();
    let cached: {from: number; to: number; rows: ReturnType<typeof volumeProfile>} | undefined;
    // Other series can insert dates between the main series' bars.
    function lowerBound(logical: number) {
        let left = 0, right = bars.length;
        while (left < right) {
            const mid = Math.floor((left + right) / 2);
            if ((scale.timeToIndex(bars[mid].day) ?? Infinity) < logical) left = mid + 1;
            else right = mid;
        }
        return left;
    }
    let rectangles: ProfileHit[] = [];
    function hitTest(x: number, y: number) {
        const hit = profileAt(rectangles, x, y);
        return hit && cached ? profileDetails(cached.rows, hit) : undefined;
    }
    const view: IPrimitivePaneView = {
        zOrder: () => 'bottom',
        renderer: () => ({
            draw(target) {
                target.useMediaCoordinateSpace(({context: ctx, mediaSize: {width, height}}) => {
                    if (kind === 'volumeProfile') {
                        rectangles = [];
                        const range = scale.getVisibleLogicalRange();
                        if (!range) return;
                        const from = lowerBound(Math.ceil(range.from)), to = lowerBound(Math.floor(range.to) + 1);
                        if (!cached || cached.from !== from || cached.to !== to) {
                            cached = {from, to, rows: volumeProfile(bars.slice(from, to), options.bins)};
                        }
                        const max = Math.max(...cached.rows.map(row => row.volume));
                        const current = profileAtPrice(cached.rows, bars[bars.length - 1]?.close);
                        ctx.save();
                        for (const row of cached.rows) {
                            if (!row.volume) continue;
                            const top = series.priceToCoordinate(row.high), bottom = series.priceToCoordinate(row.low);
                            if (top === null || bottom === null) continue;
                            ctx.fillStyle = profileBarColor(row.volume, max);
                            const rect = {top: Math.min(top, bottom), height: Math.max(1, Math.abs(bottom - top)),
                                width: width * .24 * row.volume / max, chartWidth: width, isCurrent: row === current, row};
                            rectangles.push(rect);
                            // Keep the separator inside the interactive row.
                            const barHeight = Math.max(1, rect.height - 1);
                            ctx.fillRect(0, rect.top, rect.width, barHeight);
                            if (rect.isCurrent) {
                                ctx.fillStyle = ctx.strokeStyle = PROFILE_COLORS.current;
                                ctx.fillRect(0, rect.top, 3, barHeight);
                                if (rect.width > 3 && barHeight > 3) {
                                    ctx.lineWidth = 1.5;
                                    ctx.setLineDash([6, 3]);
                                    ctx.strokeRect(.75, rect.top + .75, rect.width - 1.5, barHeight - 1.5);
                                }
                            }
                        }
                        ctx.restore();
                        return;
                    }
                    const a = series.coordinateToPrice(0), b = series.coordinateToPrice(height);
                    if (a === null || b === null) return;
                    const count = Math.min(options.levels, Math.max(1, Math.floor(height / 28)));
                    ctx.save();
                    ctx.setLineDash([5, 5]);
                    ctx.strokeStyle = '#ba91ed99';
                    ctx.fillStyle = '#a779df';
                    ctx.font = '11px sans-serif';
                    ctx.textAlign = 'right';
                    for (const price of roundNumbers(Math.min(a, b), Math.max(a, b), count, precision)) {
                        const y = series.priceToCoordinate(price);
                        if (y === null) continue;
                        ctx.beginPath();
                        ctx.moveTo(0, y);
                        ctx.lineTo(width, y);
                        ctx.stroke();
                        ctx.fillText(format.format(price), width - 6, y - 4);
                    }
                    ctx.restore();
                });
            },
        }),
    };
    series.attachPrimitive({paneViews: () => [view]});
    return {hitTest, update(next: DailyPrice[]) {bars = next; cached = undefined; rectangles = [];}};
}
