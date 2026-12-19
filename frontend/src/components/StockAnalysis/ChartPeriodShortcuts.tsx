import {useEffect, useRef, useSyncExternalStore} from 'react';
import type {IChartApi} from 'lightweight-charts';
import {useTranslation} from 'react-i18next';
import type {DailyPrice} from '../../services/stockAnalysis';
import './ChartTools.css';

import {CHART_PERIODS, readChartPeriod, saveChartPeriod, subscribeChartPeriod} from './chartPeriodPreference';

const PREFETCH_THRESHOLD = 100;

export default function ChartPeriodShortcuts({chart, bars, loadOlder, resetVersion = 0}: {loadOlder?: () => void; chart: IChartApi | null; bars: DailyPrice[]; resetVersion?: number}) {
    const {t} = useTranslation('main');
    const selected = useSyncExternalStore(subscribeChartPeriod, readChartPeriod);
    const previous = useRef<{chart: IChartApi; selected: number; resetVersion: number; first: string; needsOlder: boolean} | undefined>(undefined);
    useEffect(() => {
        if (!chart || bars.length < 2) return;
        const lastSelection = previous.current;
        const prepended = lastSelection?.chart === chart && lastSelection.first > bars[0].day;
        if (selected && lastSelection?.chart === chart && lastSelection.selected === selected &&
            lastSelection.resetVersion === resetVersion && lastSelection.first >= bars[0].day &&
            !(prepended && lastSelection.needsOlder)) return;
        const months = selected;
        const last = new Date(`${bars[bars.length - 1].day}T00:00:00Z`);
        const originalDay = last.getUTCDate();
        last.setUTCDate(1);
        last.setUTCMonth(last.getUTCMonth() - months);
        const monthEnd = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 0)).getUTCDate();
        last.setUTCDate(Math.min(originalDay, monthEnd));
        const start = last.toISOString().slice(0, 10);
        const index = months ? bars.findIndex(bar => bar.day >= start) : 0;
        previous.current = {chart, selected, resetVersion, first: bars[0].day, needsOlder: bars[0].day > start};
        const applyRange = () => chart.timeScale().setVisibleLogicalRange({from: Math.min(Math.max(0, index), bars.length - 2), to: bars.length - 1});
        if (!prepended) return applyRange();
        // The parent installs the older bars and restores the scrolled range after this effect.
        const frame = requestAnimationFrame(applyRange);
        return () => cancelAnimationFrame(frame);
    }, [chart, bars, selected, resetVersion]);
    useEffect(() => {
        if (!chart || !loadOlder) return;
        const scale = chart.timeScale();
        const checkRange = () => {
            const range = scale.getVisibleLogicalRange();
            if (!selected || (range && range.from <= PREFETCH_THRESHOLD)) loadOlder();
        };
        scale.subscribeVisibleLogicalRangeChange(checkRange);
        const frame = requestAnimationFrame(checkRange);
        return () => {
            cancelAnimationFrame(frame);
            scale.unsubscribeVisibleLogicalRangeChange(checkRange);
        };
    }, [chart, loadOlder, selected]);
    return <div className="stock-chart-periods" role="group" aria-label={t('stockAnalysis.chartTools.period')}>
        <span>{t('stockAnalysis.chartTools.period')}</span>
        {CHART_PERIODS.map(months => <button type="button" className="modal-action-cancel" key={months} aria-pressed={selected === months}
            disabled={!chart || bars.length < 2} onClick={() => saveChartPeriod(months)}>
            {t(`stockAnalysis.chartTools.${months === 0 ? 'all' : months === 12 ? 'year' : 'years'}`, {count: months / 12})}
        </button>)}
    </div>;
}
