import {useTranslation} from 'react-i18next';
import ChartQuoteTooltip, {type ChartHoverPoint} from './ChartQuoteTooltip';
import type {crosshairPriceFormatter} from './chartPriceFormat';
import {PROFILE_COLORS, type profileDetails} from './priceOverlay';

export default function ProfileTooltip({point, profile, formatPrice, close, rise, fall}: {
    point: ChartHoverPoint; profile: ReturnType<typeof profileDetails>; formatPrice: ReturnType<typeof crosshairPriceFormatter>;
    close?: number; rise: string; fall: string;
}) {
    const {t, i18n} = useTranslation('main');
    const {row, isCurrent, rank, count, share, top, height, width, chartWidth} = profile;
    function boundary(value: number) {
        const {price, change} = formatPrice(value, close);
        const tint = change?.includes('+') ? rise : change?.includes('-') ? fall : undefined;
        return <strong>{price}{change && <span style={{color: tint}}>{change}</span>}</strong>;
    }
    const percent = share.toLocaleString(i18n.resolvedLanguage, {style: 'percent', minimumFractionDigits: 2});
    const color = rank === 1 ? PROFILE_COLORS.peak : PROFILE_COLORS.hover;
    const band = {position: 'absolute', pointerEvents: 'none', zIndex: 2, top, height, left: 0, background: color} as const;
    return <>
        <div aria-hidden style={{...band, width: chartWidth, opacity: isCurrent ? 0.05 : 0.1}}/>
        <div aria-hidden style={{...band, width, opacity: isCurrent ? 0.15 : rank === 1 ? 0.55 : 0.45,
            clipPath: isCurrent ? 'inset(2px 2px 3px 3px)' : undefined}}/>
        <ChartQuoteTooltip point={point} className="stock-profile-tooltip">
            <div className="stock-chart-quote-heading">
                <strong>{t('stockAnalysis.indicators.volumeProfile')}</strong>
                {(isCurrent || rank === 1) && <span className="stock-profile-badges">
                    {isCurrent && <b style={{color: PROFILE_COLORS.current}}>{t('stockAnalysis.profile.current')}</b>}
                    {rank === 1 && <b style={{color: PROFILE_COLORS.peak}}>POC</b>}
                </span>}
            </div>
            <div className="stock-price-chart-quote-detailed">
                <div className="stock-profile-range">
                    <span>{t('stockAnalysis.profile.range')}</span>
                    <span className="stock-profile-bounds">{boundary(row.low)}<span>–</span>{boundary(row.high)}</span>
                </div>
                <div>{t('stockAnalysis.profile.share')}<strong>{percent}</strong></div>
                <div>{t('stockAnalysis.profile.rank')}<strong>{rank} / {count}</strong></div>
            </div>
        </ChartQuoteTooltip>
    </>;
}
