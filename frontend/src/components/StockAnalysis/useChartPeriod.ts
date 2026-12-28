import {useState, useSyncExternalStore} from 'react';
import type {ChartInterval} from './chartData';
import {BACKTEST_PERIOD, type ChartPeriod, readChartPeriod, saveChartPeriod, subscribeChartPeriod} from './chartPeriodPreference';

export function intervalPeriod(interval: ChartInterval, saved: ChartPeriod): ChartPeriod {
    if (interval === 'day') return saved;
    return interval === 'week' ? 60 : 0;
}

export function useChartPeriod(interval: ChartInterval, backtest = false) {
    const saved = useSyncExternalStore(subscribeChartPeriod, readChartPeriod);
    const [backtestPeriod, setBacktestPeriod] = useState<ChartPeriod>(BACKTEST_PERIOD);
    const [manualInterval, setManualInterval] = useState<ChartInterval>();
    if (manualInterval && manualInterval !== interval) setManualInterval(undefined);

    if (backtest) return {selected: backtestPeriod, selectPeriod: setBacktestPeriod};
    return {
        selected: manualInterval === interval ? saved : intervalPeriod(interval, saved),
        selectPeriod(period: ChartPeriod) {
            setManualInterval(interval);
            saveChartPeriod(period);
        },
    };
}
