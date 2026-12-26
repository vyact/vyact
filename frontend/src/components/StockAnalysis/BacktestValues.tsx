import {useTranslation} from 'react-i18next';
import {financialChangeRate} from '../../utils/stockFinancials';

export const direction = (n: number) => n > 0 ? 'up' : n < 0 ? 'down' : undefined;

export function Rate({value, signed = false}: {value?: number | null; signed?: boolean}) {
    return value == null || !Number.isFinite(value) ? <>–</> : <b data-direction={direction(value)}>
        {signed && value > 0 ? '+' : ''}{Number(value.toFixed(2))}%</b>;
}

export function useBacktestValues() {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string) => t('stockAnalysis.backtest.' + key);
    const ko = i18n.language.startsWith('ko');
    const compact = new Intl.NumberFormat(i18n.language, {notation: 'compact', maximumFractionDigits: 2});
    const amount = (n?: number | null) => {
        if (n == null || !Number.isFinite(n)) return '–';
        if (!ko) return compact.format(n);
        const value = Math.abs(n);
        const [unit, suffix] = value >= 1e12 ? [1e12, '조'] : value >= 1e8 ? [1e8, '억'] : value >= 1e6 ? [1e6, '백만'] : [1, ''];
        return (n / unit).toLocaleString('ko', {maximumFractionDigits: 2}) + suffix;
    };
    const financial = (value?: number, prev?: number) => {
        const status = prev == null || value == null ? '' : value < 0 ? prev < 0 ? 'stillLoss' : 'loss' : prev < 0 ? 'profitable' : '';
        const change = financialChangeRate(value, prev);
        return <b data-direction={status ? status === 'profitable' ? 'up' : 'down' : direction(change ?? 0)}>
            {amount(value)} {status ? '(' + tr(status) + ')' : change != null && '(' + Number(change.toFixed(2)) + '%)'}
        </b>;
    };
    const date = (day: string) => day ? new Date(day + 'T00:00:00').toLocaleDateString(i18n.language,
        {year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short'}) : '–';
    return {tr, amount, financial, date};
}
