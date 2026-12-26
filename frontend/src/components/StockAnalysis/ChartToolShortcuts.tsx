import {useTranslation} from 'react-i18next';
import type {DrawingMode} from './chartDrawings';

export default function ChartToolShortcuts({title, hint, rise, fall, mode, hasOhlc = true}: {title: string; hint?: string; rise: string; fall: string; mode?: DrawingMode; hasOhlc?: boolean}) {
    const {t} = useTranslation('main');
    return <div className="rich-tooltip-content stock-chart-ruler-shortcuts">
        <strong className="rich-tooltip-title">{title}</strong>
        {hint && <small>{hint}</small>}
        <div><span>{t((mode === 'horizontal' || mode === 'fibonacci') ? 'stockAnalysis.chartTools.pointerClick' : 'stockAnalysis.rulerClick')}</span></div>
        {mode !== 'horizontal' && <div><kbd>Esc</kbd><span>{t('stockAnalysis.chartTools.cancelStart')}</span></div>}
        {hasOhlc && <><div style={{color: rise}}><kbd>H</kbd><span>{t('stockAnalysis.high')}</span></div>
        <div style={{color: fall}}><kbd>L</kbd><span>{t('stockAnalysis.low')}</span></div>
        <div className="stock-chart-ruler-open"><kbd>O</kbd><span>{t('stockAnalysis.open')}</span></div>
        {(mode === 'horizontal' || mode === 'fibonacci') && <div><kbd>C</kbd><span>{t('stockAnalysis.close')}</span></div>}
        <small>{t('stockAnalysis.rulerHoldKey')}</small></>}
    </div>;
}
