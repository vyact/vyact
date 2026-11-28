import {ClipboardCheck, Landmark, TrendingUp} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {BankCreditSeries, BankCreditSnapshot} from '../../services/stockAnalysis';
import StockSparkline from './StockSparkline';

export const BANK_CREDIT_ICONS = {balance: Landmark, standards: ClipboardCheck, demand: TrendingUp};

export default function BankCreditIndicator({series, snapshot, onOpen}: {
    series: BankCreditSeries; snapshot?: BankCreditSnapshot; onOpen: () => void;
}) {
    const {t, i18n} = useTranslation('main', {keyPrefix: 'stockAnalysis.globalIndicators.bankCredit'});
    const data = snapshot?.data;
    const numberFormat = new Intl.NumberFormat(i18n.resolvedLanguage, {maximumFractionDigits: 2, signDisplay: 'exceptZero'});
    const balanceFormat = new Intl.NumberFormat(i18n.resolvedLanguage, {
        style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', notation: 'compact', maximumFractionDigits: 2,
    });
    const percentFormat = new Intl.NumberFormat(i18n.resolvedLanguage, {style: 'percent', maximumFractionDigits: 2, signDisplay: 'exceptZero'});
    const status = snapshot?.stale ? t(data ? 'stale' : 'unavailable') : undefined;

    const key = series;
    const Icon = BANK_CREDIT_ICONS[key];
    const survey = key === 'balance' ? undefined : data?.[key];
    const change = data?.changePercent;
    const trend = survey ? survey.value - (survey.closes?.slice(-2)[0] ?? survey.value) : change;
    return <button type="button" className="stock-global-card" data-indicator="bankCredit"
        onClick={onOpen}>
        <div className="stock-global-label">
            <Icon size={14} aria-hidden="true"/>
            <span className="stock-global-name">{t(key === 'balance' ? 'title' : key)}</span>
        </div>
        <div className="stock-global-value">
            <strong>{survey
                ? t('netValue', {value: numberFormat.format(survey.value)})
                : key === 'balance' && data?.balance != null ? balanceFormat.format(data.balance * 1e9) : '—'}</strong>
            {key === 'balance' && change != null && <span className="stock-global-change" data-direction={change > 0 ? 'up' : change < 0 ? 'down' : 'flat'}>{percentFormat.format(change / 100)}</span>}
            <StockSparkline closes={key === 'balance' ? data?.closes : survey?.closes} change={trend}/>
        </div>
        {status && <div className="stock-global-bank-meta">{status}</div>}
    </button>;
}
