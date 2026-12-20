import {useTranslation} from 'react-i18next';
import type {CSSProperties} from 'react';
import type {RatedZone} from './levelStrength';

export default function LevelDetails({zone, close, precision, date, rise, fall}: {
    zone: RatedZone; close: number; precision: number; date: string; rise: string; fall: string;
}) {
    const {t, i18n} = useTranslation('main');
    const label = (key: string) => t(`stockAnalysis.strength.${key}`);
    const price = new Intl.NumberFormat(i18n.resolvedLanguage, {maximumFractionDigits: precision});
    const percent = new Intl.NumberFormat(i18n.resolvedLanguage, {style: 'percent', maximumFractionDigits: 1});
    const distance = close ? (zone.price - close) / Math.abs(close) : null;
    const signed = new Intl.NumberFormat(i18n.resolvedLanguage, {
        style: 'percent', signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2,
    });
    const tone = distance && Math.abs(distance) >= 0.00005 ? (distance > 0 ? rise : fall) : 'var(--text-muted)';
    return <div className="stock-level-details" style={{'--level-tone': tone} as CSSProperties}>
        <div className="stock-chart-quote-heading"><strong>{label(zone.role)}</strong>
            <strong>{label(zone.strength)} · {zone.score}/100</strong></div>
        <div className="stock-price-chart-quote-detailed">
            <div><span>{label('band')}</span><b>{price.format(zone.price - zone.width)} – {price.format(zone.price + zone.width)}</b></div>
            <div><span>{label('reactions')}</span><b>{zone.reactions}</b></div>
            <div><span>{label('crossings')}</span><b>{zone.crossings}</b></div>
            <div><span>{label('volume')}</span><b>{zone.ratio === null ? '—' : percent.format(zone.ratio)}</b></div>
            <div><span>{label('move')}</span><b>{zone.price && zone.reactions ? percent.format(zone.average / Math.abs(zone.price)) : '—'}</b></div>
            <div><span>{label('last')}</span><b>{zone.reactions ? date : '—'}</b></div>
            {zone.flipped && <strong>{label('flip')}</strong>}
        </div>
        <div className="stock-level-distance">
            <span>{label('center')} · {label('distance')}</span>
            <strong>{price.format(zone.price)} <b>{distance === null ? '—' : signed.format(distance)}</b></strong>
        </div>
    </div>;
}
