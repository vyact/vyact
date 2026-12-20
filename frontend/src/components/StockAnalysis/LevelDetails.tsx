import {levelColor} from './patternOverlay';
import {useTranslation} from 'react-i18next';
import type {RatedZone} from './levelStrength';

export default function LevelDetails({zone, close, precision, rise, fall}: {
    zone: RatedZone; close: number; precision: number; rise: string; fall: string;
}) {
    const {t, i18n} = useTranslation('main');
    const label = (key: string) => t(`stockAnalysis.strength.${key}`);
    const price = new Intl.NumberFormat(i18n.resolvedLanguage, {maximumFractionDigits: precision});
    const percent = new Intl.NumberFormat(i18n.resolvedLanguage, {style: 'percent', maximumFractionDigits: 1});
    const {change, ratio} = zone.visits[zone.role];
    const distance = close ? (zone.price - close) / Math.abs(close) : null;
    const signed = new Intl.NumberFormat(i18n.resolvedLanguage, {
        style: 'percent', signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2,
    });
    const changeColor = (value: number | null) => value !== null && Math.abs(value) >= 0.00005
        ? (value > 0 ? rise : fall) : 'var(--text-muted)';
    const renderChange = (value: number | null) =>
        <b style={{color: changeColor(value)}}>{value === null ? '—' : signed.format(value)}</b>;
    return <div className="stock-level-details">
        <div className="stock-chart-quote-heading"><strong style={{color: levelColor(zone.role)}}>{label(zone.role)}</strong>
            <strong>{label(zone.strength)} · {zone.score}/100</strong></div>
        <div className="stock-price-chart-quote-detailed">
            <div><span>{label('band')}</span><b>{price.format(zone.price - zone.width)} – {price.format(zone.price + zone.width)}</b></div>
            <div><span>{label('move')}</span>
                {renderChange(change)}</div>
            <div><span>{label('volume')}</span><b>{ratio === null ? '—' : percent.format(ratio)}</b></div>
        </div>
        <div className="stock-level-distance">
            <span>{label('center')} · {label('distance')}</span>
            <strong>{price.format(zone.price)} {renderChange(distance)}</strong>
        </div>
    </div>;
}
