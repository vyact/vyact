import {useTranslation} from 'react-i18next';
import type {MarketIndex} from '../../services/stockAnalysis';
import './GlobalMarketRiskBadge.css';

const RISK_ON_DIRECTIONS: Partial<Record<string, 'up' | 'down'>> = {
    ACWI: 'up',
    '^VIX': 'down',
    'BTC-USD': 'up',
    HYG: 'up',
};

export default function GlobalMarketRiskBadge({quote}: {quote?: MarketIndex}) {
    const {t} = useTranslation('main');
    const change = quote?.changePercent;
    const riskOnDirection = quote && RISK_ON_DIRECTIONS[quote.symbol];
    if (!riskOnDirection || quote?.stale || change == null || !Number.isFinite(change) || change === 0) return null;

    const direction = change > 0 ? 'up' : 'down';
    const signal = direction === riskOnDirection ? 'riskOn' : 'riskOff';
    return <span className="stock-global-signal" data-signal={signal}>{t(`stockAnalysis.globalIndicators.${signal}`)}</span>;
}
