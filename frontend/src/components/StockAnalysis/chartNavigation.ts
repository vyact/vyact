import type {ITimeScaleApi, Time} from 'lightweight-charts';

type Scale = Pick<ITimeScaleApi<Time>, 'timeToIndex' | 'getVisibleLogicalRange' | 'scrollPosition' | 'scrollToPosition' | 'options'>;

// Only pan: preserve bar spacing and exclude projected dates after the last traded candle.
export function latestPosition(scale: Scale, lastDay: string) {
    const range = scale.getVisibleLogicalRange();
    const last = scale.timeToIndex(lastDay);
    return !range || last == null ? null : scale.scrollPosition() + (last - range.to);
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
