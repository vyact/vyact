import {useTranslation} from 'react-i18next';
import ChartQuoteTooltip, {type ChartHoverPoint} from './ChartQuoteTooltip';
import type {crosshairPriceFormatter} from './chartPriceFormat';
import type {profileDetails} from './priceOverlay';

export default function ProfileTooltip({point, profile, formatPrice, close, rise, fall}: {
    point: ChartHoverPoint; profile: ReturnType<typeof profileDetails>; formatPrice: ReturnType<typeof crosshairPriceFormatter>;
    close?: number; rise: string; fall: string;
}) {
    const {t, i18n} = useTranslation('main');
    const {row, rank, count, share, top, height, width, chartWidth} = profile;
    function boundary(value: number) {
        const {price, change} = formatPrice(value, close);
        const tint = change?.includes('+') ? rise : change?.includes('-') ? fall : undefined;
        return <strong>{price}{change && <span style={{color: tint}}>{change}</span>}</strong>;
    }
    const percent = share.toLocaleString(i18n.resolvedLanguage, {style: 'percent', minimumFractionDigits: 2});
    const color = rank === 1 ? '#efaa49' : '#5495ed';
    return <>
        <div aria-hidden style={{position: 'absolute', pointerEvents: 'none', zIndex: 2, top, height, left: 0,
            width: chartWidth, background: color + '22'}}>
            <div style={{width, height, background: color + '55'}}/>
        </div>
        <ChartQuoteTooltip point={point} className="stock-profile-tooltip">
            <div className="stock-chart-quote-heading">
                <strong>{t('stockAnalysis.indicators.volumeProfile')}</strong>
                {rank === 1 && <strong style={{color}}>POC</strong>}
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
