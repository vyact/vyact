import {useState, type RefObject} from 'react';
import type {ChartSnapshot} from './chartSnapshot';
import {ArrowLeft} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {type BankCreditHistory, type BankCreditSeries, type StockMarket, type StockSymbol} from '../../services/stockAnalysis';
import {Tooltip} from '../common/Tooltip/Tooltip';
import '../common/HelpIcon.css';
import ModalTabs from '../common/ModalTabs/ModalTabs';
import BankCreditChart from './BankCreditChart';
import StockLoadingIndicator from './StockLoadingIndicator';

export const BANK_CREDIT_CODES = {balance: 'TOTCI', standards: 'DRTSCILM', demand: 'DRSDCILM'} as const;

export default function BankCreditDetail({market, series, history, captureChart, onBack, directory}: {market: StockMarket; series: BankCreditSeries; history?: BankCreditHistory; captureChart: RefObject<(() => ChartSnapshot) | null>; onBack: () => void; directory: StockSymbol[]}) {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string) => t(`stockAnalysis.globalIndicators.bankCredit.${key}`);
    const title = tr(series === 'balance' ? 'title' : series);
    const code = BANK_CREDIT_CODES[series];
    const observations = history?.data?.[series];
    const survey = series !== 'balance';
    const [comparisonTarget, setComparisonTarget] = useState<HTMLDivElement | null>(null);

    return <>
        <div className="stock-analysis-heading">
            <div className="stock-analysis-chart-title">
                <button type="button" className="stock-analysis-back" aria-label={t('stockAnalysis.sectorMap')}
                    aria-keyshortcuts="Meta+ArrowLeft Control+ArrowLeft" onClick={onBack}><ArrowLeft size={16} aria-hidden="true"/></button>
                <p className="stock-symbol-label">{code}</p>
                <h1>{title}</h1>
                <Tooltip multiline size="medium" placement="below" content={<span className="rich-tooltip-content">
                    <strong className="rich-tooltip-title">{title}</strong>
                    <span className="rich-tooltip-description">{tr(`help.${series}.description`)}</span>
                    <span className="rich-tooltip-description"><strong>↑</strong> {tr(`help.${series}.up`)}</span>
                    <span className="rich-tooltip-description"><strong>↓</strong> {tr(`help.${series}.down`)}</span>
                    <span className="rich-tooltip-callout">{tr(`help.${series}.note`)}</span>
                </span>}>
                    <button type="button" className="help-icon-button" aria-label={t('stockAnalysis.indicatorHelp.label', {name: title})}>?</button>
                </Tooltip>
            </div>
            <div className="stock-analysis-header-actions">
                <div className="stock-analysis-comparison-action" ref={setComparisonTarget}/>
            </div>
        </div>
        <div className="stock-analysis-detail-tabs">
            <ModalTabs tabs={[{key: 'chart', label: t('stockAnalysis.history.chart')}]} activeKey="chart" onChange={() => {}}/>
        </div>
        <div className="stock-analysis-detail-panel" aria-busy={!history}>
            <div className="stock-analysis-chart-stage">
                {!history && <StockLoadingIndicator title={title} iconOnly/>}
                {history?.stale && <p role="status">{tr(observations ? 'stale' : 'unavailable')}</p>}
                {!!observations?.length && <BankCreditChart key={series} market={market} symbol={code} name={title} captureChart={captureChart} label={tr(survey ? series : 'balanceChart')}
                    observations={observations}
                    locale={i18n.resolvedLanguage} survey={survey} directory={directory} comparisonTarget={comparisonTarget}/>}
            </div>
            <footer className="stock-chart-attribution stock-analysis-caption">
                <a href={`https://fred.stlouisfed.org/series/${code}`} target="_blank" rel="noreferrer">FRED</a>
                <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView Lightweight Charts™ · © 2025 TradingView, Inc.</a>
            </footer>
        </div>
    </>;
}
