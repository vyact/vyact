import type {ITimeScaleApi, Time} from 'lightweight-charts';
import type {ChartPeriod} from './chartPeriodPreference';
import {chartPeriodRange} from './chartPeriodRange';

type Scale = Pick<ITimeScaleApi<Time>, 'timeToIndex' | 'getVisibleLogicalRange' | 'scrollPosition' | 'scrollToPosition' | 'options'>;

export function latestRange(scale: Pick<Scale, 'timeToIndex'>, bars: readonly {day: string}[], period: ChartPeriod) {
    if (bars.length < 2) return null;
    const {range} = chartPeriodRange(bars, period);
    // Comparison dates and projected spans can extend the chart beyond the traded dates.
    const from = scale.timeToIndex(bars[range.from].day);
    const to = scale.timeToIndex(bars[range.to].day);
    return from == null || to == null ? null : {from, to};
}

export function panChart(scale: Scale, lastDay: string, event: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey'>) {
    const {deltaX, deltaY, deltaMode, ctrlKey} = event;
    if (ctrlKey || !deltaX || Math.abs(deltaX) < Math.abs(deltaY)) return false;
    const range = scale.getVisibleLogicalRange();
    const last = scale.timeToIndex(lastDay);
    if (!range || last == null) return false;
    // Match Lightweight Charts' horizontal wheel sensitivity without applying diagonal zoom.
    const pixels = deltaX * (deltaMode === 1 ? 32 : deltaMode === 2 ? 120 : 1);
    const shift = pixels * 0.8 / scale.options().barSpacing;
    const distance = shift > 0 ? Math.min(shift, Math.max(0, last - range.to)) : shift;
    if (distance) scale.scrollToPosition(scale.scrollPosition() + distance, false);
    return true;
}
