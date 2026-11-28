import {useEffect, useState} from 'react';
import {ClipboardCheck, Landmark, TrendingUp} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {stockAnalysis, type BankCreditSeries, type BankCreditSnapshot} from '../../services/stockAnalysis';
import StockSparkline from './StockSparkline';

const REFRESH_MS = 15 * 60 * 1000;

const INDICATORS = [
    {key: 'balance', icon: Landmark},
    {key: 'standards', icon: ClipboardCheck},
    {key: 'demand', icon: TrendingUp},
] as const;

export default function BankCreditIndicator({hidden, onOpen}: {hidden: boolean; onOpen: (series: BankCreditSeries) => void}) {
    const {t, i18n} = useTranslation('main', {keyPrefix: 'stockAnalysis.globalIndicators.bankCredit'});
    const [snapshot, setSnapshot] = useState<BankCreditSnapshot>();
    useEffect(() => {
        if (hidden) return;
        const controller = new AbortController();
        let nextRefresh = 0;
        let pending = false;
        let timer: number | undefined;
        const refresh = async () => {
            if (document.hidden || pending || Date.now() < nextRefresh) return;
            pending = true;
            try {
                const result = await stockAnalysis.bankCredit(controller.signal);
                if (!controller.signal.aborted) setSnapshot(result);
            } catch {
                if (!controller.signal.aborted) setSnapshot(previous => ({data: previous?.data ?? null, stale: true}));
            } finally {
                pending = false;
                nextRefresh = Date.now() + REFRESH_MS;
                if (!controller.signal.aborted) {
                    window.clearTimeout(timer);
                    timer = window.setTimeout(() => void refresh(), REFRESH_MS);
                }
            }
        };
        void refresh();
        document.addEventListener('visibilitychange', refresh);
        return () => {
            controller.abort();
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', refresh);
        };
    }, [hidden]);

    const data = snapshot?.data;
    const numberFormat = new Intl.NumberFormat(i18n.resolvedLanguage, {maximumFractionDigits: 2, signDisplay: 'exceptZero'});
    const balanceFormat = new Intl.NumberFormat(i18n.resolvedLanguage, {
        style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', notation: 'compact', maximumFractionDigits: 2,
    });
    const percentFormat = new Intl.NumberFormat(i18n.resolvedLanguage, {style: 'percent', maximumFractionDigits: 2, signDisplay: 'exceptZero'});
    const status = snapshot?.stale ? t(data ? 'stale' : 'unavailable') : undefined;

    return <>{INDICATORS.map(({key, icon: Icon}) => {
        const survey = key === 'balance' ? undefined : data?.[key];
        const change = data?.changePercent;
        const trend = survey ? survey.value - (survey.closes?.slice(-2)[0] ?? survey.value) : change;
        return <button type="button" className="stock-global-card" data-indicator="bankCredit"
            key={key} onClick={() => onOpen(key)}>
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
    })}</>;
}
