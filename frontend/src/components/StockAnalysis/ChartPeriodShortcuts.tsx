import {chartPeriodRange} from './chartPeriodRange';
import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import type {IChartApi} from 'lightweight-charts';
import {useTranslation} from 'react-i18next';
import type {DailyPrice} from '../../services/stockAnalysis';
import './ChartTools.css';

import {type ChartPeriod, BACKTEST_PERIOD, CHART_PERIODS, readChartPeriod, saveChartPeriod, subscribeChartPeriod} from './chartPeriodPreference';

const PREFETCH_THRESHOLD = 100;

export default function ChartPeriodShortcuts({backtest, chart, bars, loadOlder, sellDay, resetVersion = 0}: {backtest?: boolean; sellDay?: string; loadOlder?: () => void; chart: IChartApi | null; bars: DailyPrice[]; resetVersion?: number}) {
    const {t} = useTranslation('main');
    const saved = useSyncExternalStore(subscribeChartPeriod, readChartPeriod);
    const [localPeriod, setLocalPeriod] = useState<ChartPeriod>(BACKTEST_PERIOD);
    const selected = backtest ? localPeriod : saved;
    const selectPeriod = backtest ? setLocalPeriod : saveChartPeriod;
    const previous = useRef<{chart: IChartApi; selected: number; resetVersion: number; first: string; needsOlder: boolean} | undefined>(undefined);
    useEffect(() => {
        if (!chart || bars.length < 2) return;
        const lastSelection = previous.current;
        const prepended = lastSelection?.chart === chart && lastSelection.first > bars[0].day;
        if (lastSelection?.chart === chart && lastSelection.selected === selected &&
            lastSelection.resetVersion === resetVersion && lastSelection.first >= bars[0].day &&
            !(prepended && (!selected || lastSelection.needsOlder))) return;
        const {range, needsOlder} = chartPeriodRange(bars, selected, sellDay);
        previous.current = {chart, selected, resetVersion, first: bars[0].day, needsOlder};
        const applyRange = () => chart.timeScale().setVisibleLogicalRange(range);
        if (!prepended) return applyRange();
        // The parent installs the older bars and restores the scrolled range after this effect.
        const frame = requestAnimationFrame(applyRange);
        return () => cancelAnimationFrame(frame);
    }, [chart, bars, selected, resetVersion, sellDay]);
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
            disabled={!chart || bars.length < 2} onClick={() => selectPeriod(months)}>
            {t(`stockAnalysis.chartTools.${months === 0 ? 'all' : months === 12 ? 'year' : 'years'}`, {count: months / 12})}
        </button>)}
    </div>;
}
