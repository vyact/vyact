import {useTranslation} from 'react-i18next';
import type {MarketIndex} from '../../services/stockAnalysis';
import './GlobalMarketRiskBadge.css';

const RISK_LOOKBACK_DAILY_BARS = 5;
const MIN_RISK_CHANGE_PERCENT = 0.25;

const RISK_ON_DIRECTIONS: Partial<Record<string, 'up' | 'down'>> = {
    ACWI: 'up',
    '^VIX': 'down',
    'BTC-USD': 'up',
    HYG: 'up',
};

export default function GlobalMarketRiskBadge({quote}: {quote?: MarketIndex}) {
    const {t} = useTranslation('main');
    const riskOnDirection = quote && RISK_ON_DIRECTIONS[quote.symbol];
    const closes = quote?.closes;
    if (!riskOnDirection || quote?.stale || !closes || closes.length <= RISK_LOOKBACK_DAILY_BARS) return null;

    const latestIndex = closes.length - 1;
    const latestClose = closes[latestIndex];
    const previousClose = closes[latestIndex - RISK_LOOKBACK_DAILY_BARS];
    if (!Number.isFinite(latestClose) || !Number.isFinite(previousClose) || latestClose <= 0 || previousClose <= 0) return null;

    const changePercent = (latestClose - previousClose) / previousClose * 100;
    const direction = changePercent > 0 ? 'up' : 'down';
    const signal = Math.abs(changePercent) < MIN_RISK_CHANGE_PERCENT
        ? 'riskNeutral'
        : direction === riskOnDirection ? 'riskOn' : 'riskOff';
    return <span className="stock-global-signal" data-signal={signal}>{t(`stockAnalysis.globalIndicators.${signal}`)}</span>;
}
