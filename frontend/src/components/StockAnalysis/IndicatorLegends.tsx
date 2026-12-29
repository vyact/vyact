import {CircleHelp} from 'lucide-react';
import {Tooltip} from '../common/Tooltip/Tooltip';
import {OVERLAY_INDICATORS, type OverlayIndicator} from './overlayIndicators';
import {createPortal} from 'react-dom';
import {useTranslation} from 'react-i18next';
import type {IChartApi} from 'lightweight-charts';
import {BREADTH_SESSIONS} from './relativeStrength';
import {calculateIndicator, type Indicator, type IndicatorBar} from './technicalIndicators';
import type {IndicatorSettings} from './indicatorSettings';
import './IndicatorSettings.css';

const INDICATOR_LINE_KEYS: Record<string, string> = {Tenkan: 'conversion', Kijun: 'base', 'Senkou A': 'spanA', 'Senkou B': 'spanB', Chikou: 'lagging', M: 'middle', U: 'upper', L: 'lower'};

export default function IndicatorLegends({interval, benchmark, rise, fall, breadthMarket, chart, indicators, settings, bars, hoveredDay, hasActivity}: {
    chart: IChartApi | null; indicators: Indicator[]; settings: IndicatorSettings; bars: IndicatorBar[]; benchmark?: string; rise: string; fall: string; breadthMarket?: string; interval: string; hoveredDay?: string; hasActivity: boolean;
}) {
    const {t, i18n} = useTranslation('main');
    if (!chart) return null;
    const number = new Intl.NumberFormat(i18n.resolvedLanguage, {maximumFractionDigits: 2, notation: 'compact'});
    const hoverIndex = bars.findIndex(row => row.day === hoveredDay);
    const index = hoveredDay ? hoverIndex : bars.length - 1;
    const period = interval === 'day' ? t('stockAnalysis.rsDays', {value: settings.rs.days}) : t('stockAnalysis.rsWeeks', {value: settings.rs.weeks});
    const rs = bars[index]?.rs;
    const breadth = bars[index]?.breadth;
    const trend = breadth?.trend;
    const net = breadth ? breadth.upCnt - breadth.downCnt : 0;
    const count = (value: number) => value.toLocaleString(i18n.resolvedLanguage);
    const signed = (value: number, digits = 0) => value.toLocaleString(i18n.resolvedLanguage, {
        signDisplay: 'exceptZero', minimumFractionDigits: digits, maximumFractionDigits: digits,
    });
    const directionColor = (value: number) => value > 0 ? rise : value < 0 ? fall : undefined;
    const firstPane = hasActivity ? 2 : 1;
    const help = (title: string, content: React.ReactNode) => (
        <Tooltip interactive={false} multiline size="medium" placement="below" align="start" content={<div className="rich-tooltip-content stock-indicator-help">
            <strong className="rich-tooltip-title">{title}</strong>
            {content}
        </div>}>
            <button type="button" className="stock-indicator-help-button" aria-label={t('stockAnalysis.indicatorHelp.label', {name: title})}
                onPointerDown={event => event.stopPropagation()}><CircleHelp size={14} aria-hidden="true"/></button>
        </Tooltip>
    );
    const breadthPeriod = t('stockAnalysis.rsTradingDays', {value: BREADTH_SESSIONS});
    const panels = indicators.filter(kind => !OVERLAY_INDICATORS.includes(kind as OverlayIndicator));
    const overlays = indicators.filter(kind => OVERLAY_INDICATORS.includes(kind as OverlayIndicator));
    return <>{indicators.map(kind => {
        const overlayIndex = overlays.indexOf(kind);
        const pane = chart.panes()[overlayIndex >= 0 ? 0 : firstPane + panels.indexOf(kind)]?.getHTMLElement();
        const target = pane?.children[1]?.firstElementChild;
        if (!target) return null;
        const lines = calculateIndicator(kind, bars, settings);
        const reading = t(`stockAnalysis.indicatorHelp.${kind}.reading`, {
            period: kind === 'rs' && interval === 'day' ? t('stockAnalysis.rsTradingDays', {value: settings.rs.days}) : period,
        });
        return createPortal(<div className="stock-indicator-legend" style={overlayIndex >= 0 ? {top: 6 + overlayIndex * 24} : undefined}>
            {help(t(`stockAnalysis.indicators.${kind}`), <>
                <p className="rich-tooltip-description">{t(`stockAnalysis.indicatorHelp.${kind}.description`)}</p>
                <strong className="stock-indicator-help-heading">{t('stockAnalysis.indicatorHelp.reading')}</strong>
                {reading.includes('\n') ? <ul className="stock-indicator-help-list">
                    {reading.split('\n').map(text => <li key={text}>{text}</li>)}
                </ul> : <>
                    <p className="rich-tooltip-description">{reading}</p>
                    <div className="rich-tooltip-callout">{t('stockAnalysis.indicatorHelp.caution')}</div>
                </>}
            </>)}
            <strong>{t(`stockAnalysis.indicators.${kind}`)}</strong>
            {kind === 'adl' ? <>
                <span>{breadthMarket}</span>
                {breadth ? <>
                    <strong style={{color: directionColor(net)}}>{t(net > 0 ? 'stockAnalysis.adlUp' : net < 0 ? 'stockAnalysis.adlDown' : 'stockAnalysis.adlEven', {value: count(Math.abs(net))})}</strong>
                    <span style={{color: rise}}>↑ {count(breadth.upCnt)}</span>
                    <span style={{color: fall}}>↓ {count(breadth.downCnt)}</span>
                    <span className="stock-adl-muted">→ {breadth.flatCnt == null ? '—' : count(breadth.flatCnt)}</span>
                    {trend && <>
                        <span className="stock-adl-period">
                            {help(breadthPeriod, <>
                                <p className="rich-tooltip-description">{t('stockAnalysis.adlPeriodHelp', {market: breadthMarket, value: BREADTH_SESSIONS})}</p>
                                <div className="rich-tooltip-callout">{t('stockAnalysis.adlDivergence')}</div>
                            </>)}
                            {breadthPeriod}
                        </span>
                        <span style={{color: directionColor(trend.indexPercent)}}>{breadthMarket} {signed(trend.indexPercent, 2)}%</span>
                        <span style={{color: directionColor(trend.advances)}}>ADL {signed(trend.advances)}</span>
                    </>}
                    <span className="stock-adl-muted">{t('stockAnalysis.adlTotal', {value: count(bars[index].adl!)})}</span>
                </> : <span>—</span>}
            </> : kind === 'rs' ? <span style={{color: lines[0].color}}>
                {benchmark} · {period}
                {' '}{rs == null ? '—' : number.format(rs) + '%'}
            </span> : lines.filter(line => !line.hidden).map(line => <span key={line.label} style={{color: line.color}}>
                {line.label.startsWith('Signal') ? `${t('stockAnalysis.indicatorLines.signal')} (${settings[kind].signal})` : line.label === 'Histogram' ? t('stockAnalysis.indicatorHistogram') : INDICATOR_LINE_KEYS[line.label] ? t(`stockAnalysis.indicatorLines.${INDICATOR_LINE_KEYS[line.label]}`) : line.label}
                {' '}{line.values[index] == null ? '—' : number.format(line.values[index]!)}
            </span>)}
        </div>, target, kind);
    })}</>;
}
