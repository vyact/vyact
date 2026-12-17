import {createContext, useContext} from 'react';
import {DEFAULT_MOVING_AVERAGES, MAX_MA_PERIOD, type MovingAverage} from './chartData';
import type {QuoteDisplayMode} from './ChartQuoteDetails';
import useCachedStockPreferences from './useCachedStockPreferences';

type Profile = {enabled: boolean; averages: MovingAverage[]};
type Scope = 'stock' | 'week' | 'quarter';
type Preferences = Record<Scope, Profile> & {quoteMode: QuoteDisplayMode};
const CACHE_KEY = 'vyact:stock-analysis:chart-settings';

function legacy(key: string) {
    try {return localStorage.getItem('vyact:stock-analysis:' + key);} catch {return null;}
}

function legacyAverages(key: string) {
    try {return JSON.parse(legacy(key) ?? 'null');} catch {return null;}
}

function profile(value: Profile | undefined, key: string, enabled = false): Profile {
    const source = value?.averages ?? legacyAverages(key);
    const entries = Array.isArray(source) ? source.map((entry, index) => typeof entry === 'number'
        ? {period: entry, color: DEFAULT_MOVING_AVERAGES[index % DEFAULT_MOVING_AVERAGES.length].color} : entry) : null;
    const valid = entries?.every(entry => entry && Number.isInteger(entry.period) && entry.period >= 1 &&
        entry.period <= MAX_MA_PERIOD && /^#[0-9a-f]{6}$/i.test(entry.color));
    return {enabled: value?.enabled ?? enabled, averages: entries && valid ? entries : DEFAULT_MOVING_AVERAGES};
}

export function normalizeChartPreferences(value: unknown): Preferences {
    const saved = value as Partial<Preferences> | null;
    return {
        quoteMode: (saved?.quoteMode ?? legacy('quote-mode')) === 'header' ? 'header' : 'tooltip',
        stock: profile(saved?.stock, 'ma-periods', saved?.stock == null && legacy('ma-enabled') === 'true'),
        week: profile(saved?.week, 'bank-credit-ma:week'),
        quarter: profile(saved?.quarter, 'bank-credit-ma:quarter'),
    };
}

export function useChartPreferenceStore() {
    return useCachedStockPreferences('chart-settings', CACHE_KEY, normalizeChartPreferences);
}

export const ChartPreferenceContext = createContext<ReturnType<typeof useChartPreferenceStore> | null>(null);

export default function useChartPreferences(scope: Scope) {
    const store = useContext(ChartPreferenceContext);
    if (!store) throw new Error('Missing chart preference provider');
    const {items, setItems, failed, retry} = store;
    return {
        ...items[scope], quoteMode: items.quoteMode, failed, retry,
        toggle: () => setItems(previous => ({...previous, [scope]: {...previous[scope], enabled: !previous[scope].enabled}})),
        save: (averages: MovingAverage[], quoteMode: QuoteDisplayMode) =>
            setItems(previous => ({...previous, quoteMode, [scope]: {...previous[scope], averages}})),
    };
}
