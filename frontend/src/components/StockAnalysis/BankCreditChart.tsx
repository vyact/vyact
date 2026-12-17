import MovingAverageValues from './MovingAverageValues';
import {useEffect, useMemo, useRef, useState, type RefObject} from 'react';
import {createChart, CrosshairMode, LineSeries, type IChartApi, type MouseEventParams} from 'lightweight-charts';
import {Settings} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import './ChartTools.css';
import {movingAverage} from './chartData';
import {addChartSnapshotHeading, drawChartIndicatorLegends, type ChartSnapshot, type ChartSnapshotContext} from './chartSnapshot';
import useChartPreferences from './useChartPreferences';
import ChartActions from './ChartActions';
import ChartDrawingTools from './ChartDrawingTools';
import ChartQuoteTooltip, {type ChartHoverPoint} from './ChartQuoteTooltip';
import {ChartQuoteChange} from './ChartQuoteDetails';
import ChartSettings from './ChartSettings';
import StockComparison from './StockComparison';
import {attachChartDrawings, type DrawingMode} from './chartDrawings';
import {attachChartRuler, chartDay} from './chartRuler';
import type {BankCreditHistory, BankCreditObservation, StockMarket, StockSymbol} from '../../services/stockAnalysis';

const CHART_EDGE_PADDING = 8;
const RANGE_YEARS = [1, 3, 5, 10, 0] as const;

interface BankCreditChartProps {
    label: string;
    symbol: string;
    market: StockMarket;
    name: string;
    captureChart: RefObject<(() => ChartSnapshot) | null>;
    observations: BankCreditObservation[];
    locale?: string;
    survey: boolean;
    directory: StockSymbol[];
    bankCreditHistory?: BankCreditHistory;
    comparisonTarget: HTMLDivElement | null;
}

export default function BankCreditChart({label, market, symbol, name, captureChart, observations, locale, survey, directory, comparisonTarget, bankCreditHistory}: BankCreditChartProps) {
    const {t} = useTranslation('main');
    const preferences = useChartPreferences(survey ? 'quarter' : 'week');
    const {quoteMode, averages, enabled: averagesEnabled} = preferences;
    const rows = useMemo(() => observations.map(({date, value}) => ({
        day: date, open: value, high: value, low: value, close: value, volume: null,
    })), [observations]);
    const averageLines = useMemo(() => averagesEnabled
        ? averages.map(entry => ({...entry, points: movingAverage(rows, entry.period)})) : [], [averagesEnabled, averages, rows]);
    const comparisonSnapshot = useRef<ChartSnapshotContext['comparisons']>([]);
    const [comparisonQuoteTarget, setComparisonQuoteTarget] = useState<HTMLDivElement | null>(null);

    const [settingsOpen, setSettingsOpen] = useState(false);
    const [measuring, setMeasuring] = useState(false);
    const [drawingMode, setDrawingMode] = useState<DrawingMode>(null);
    const [hover, setHover] = useState<ChartHoverPoint & {day: string}>();
    const drawings = useRef<ReturnType<typeof attachChartDrawings> | null>(null);
    const ruler = useRef<ReturnType<typeof attachChartRuler> | null>(null);
    const [range, setRange] = useState<(typeof RANGE_YEARS)[number]>(survey ? 10 : 5);
    const chartRef = useRef<IChartApi | null>(null);
    const [chart, setChart] = useState<IChartApi | null>(null);
    const container = useRef<HTMLDivElement>(null);
    const [resetVersion, setResetVersion] = useState(0);
    const rise = 'var(--stock-market-up)';
    const fall = 'var(--stock-market-down)';
    const valueFormat = new Intl.NumberFormat(locale, {maximumFractionDigits: 2});
    const hoveredIndex = hover ? observations.findIndex(point => point.date === hover.day) : -1;
    const formatValue = (value: number) => survey
        ? t('stockAnalysis.globalIndicators.bankCredit.netValue', {value: valueFormat.format(value)})
        : valueFormat.format(value);
    const periodLabel = t('stockAnalysis.chartTools.period');

    useEffect(() => {
        const node = container.current;
        if (!node) return;
        const style = getComputedStyle(node);
        const color = (name: string) => style.getPropertyValue(name).trim();
        const border = color('--border');
        const valueFormat = new Intl.NumberFormat(locale, {maximumFractionDigits: 2});
        const instance = createChart(node, {
            autoSize: true,
            layout: {background: {color: color('--bg')}, textColor: color('--text-secondary'), attributionLogo: false},
            localization: {locale},
            grid: {vertLines: {visible: false}, horzLines: {color: border}},
            rightPriceScale: {borderColor: border},
            timeScale: {borderColor: border, minBarSpacing: 0.05, fixLeftEdge: true, fixRightEdge: true},
        });
        const line = instance.addSeries(LineSeries, {
            color: color('--accent'),
            lineWidth: 2,
            priceLineVisible: false,
            priceFormat: {type: 'custom', minMove: 0.01, formatter: (value: number) => valueFormat.format(value)},
        });
        line.setData(observations.map(({date, value}) => ({time: date, value})));
        if (survey) line.createPriceLine({price: 0, color: color('--text-muted'), lineWidth: 1, axisLabelVisible: false});
        const onCrosshairMove = ({time, point, paneIndex}: MouseEventParams) => {
            const day = chartDay(time);
            setHover(day && time && point && paneIndex === 0 ? {
                day,
                x: (instance.timeScale().timeToCoordinate(time) ?? point.x) + instance.priceScale('left').width(),
                y: point.y,
                chartWidth: node.clientWidth,
                chartHeight: node.clientHeight,
            } : undefined);
        };
        instance.subscribeCrosshairMove(onCrosshairMove);
        const percent = new Intl.NumberFormat(locale, {style: 'percent', maximumFractionDigits: 2});
        ruler.current = attachChartRuler(instance, line, rows, (change, periods) => {
            const value = survey
                ? t('stockAnalysis.globalIndicators.bankCredit.netValue', {value: valueFormat.format(Math.abs(change))})
                : percent.format(Math.abs(change));
            return t('stockAnalysis.measureResult', {change: `${change < 0 ? '▼' : change > 0 ? '▲' : '•'} ${value}`, periods: valueFormat.format(periods)});
        }, {rise, fall}, undefined, survey ? (first, last) => last - first : undefined);
        drawings.current = attachChartDrawings(instance, line, rows);
        chartRef.current = instance;
        setChart(instance);
        return () => {
            instance.unsubscribeCrosshairMove(onCrosshairMove);
            ruler.current?.dispose();
            drawings.current?.dispose();
            ruler.current = null;
            drawings.current = null;
            chartRef.current = null;
            instance.remove();
        };
    }, [locale, observations, rows, survey, t]);

    useEffect(() => {
        if (!chart || chart !== chartRef.current) return;
        const activeDrawing = settingsOpen ? null : drawingMode;
        const activeRuler = !settingsOpen && measuring;
        chart.applyOptions({crosshair: {mode: activeDrawing || activeRuler ? CrosshairMode.Normal : CrosshairMode.Magnet}});
        drawings.current?.setMode(activeDrawing);
        ruler.current?.setEnabled(activeRuler);
    }, [chart, drawingMode, measuring, settingsOpen]);

    useEffect(() => {
        if (!chart || chart !== chartRef.current) return;
        const scale = chart.timeScale();
        if (observations.length < 2) {
            scale.fitContent();
            return;
        }
        const last = observations[observations.length - 1].date;
        const cutoff = new Date(last);
        cutoff.setUTCFullYear(cutoff.getUTCFullYear() - range);
        const start = range === 0 ? 0 : observations.findIndex(point => point.date >= cutoff.toISOString().slice(0, 10));
        const firstIndex = Math.min(Math.max(start, 0), observations.length - 2);
        const lastIndex = observations.length - 1;
        const spacing = Math.max(1, scale.width() - 2 * CHART_EDGE_PADDING) / (lastIndex - firstIndex);
        const trim = Math.max(0, 0.5 - CHART_EDGE_PADDING / spacing);
        scale.setVisibleLogicalRange({from: firstIndex + trim, to: lastIndex - trim});
    }, [range, chart, observations, resetVersion]);

    useEffect(() => {
        if (!chart || chart !== chartRef.current || !averagesEnabled) return;
        const series = averageLines.map(({points, color}) => {
            const average = chart.addSeries(LineSeries, {color, lineWidth: 1, lastValueVisible: false,
                priceLineVisible: false, crosshairMarkerVisible: false});
            average.setData(points);
            return average;
        });
        return () => {
            if (chart === chartRef.current) series.forEach(average => chart.removeSeries(average));
        };
    }, [chart, averageLines, averagesEnabled]);

    useEffect(() => {
        if (!chart || chart !== chartRef.current) return;
        captureChart.current = () => {
            const visible = chart.timeScale().getVisibleRange();
            const canvas = chart.takeScreenshot(true, false);
            drawChartIndicatorLegends(canvas, chart.chartElement());
            return {canvas: addChartSnapshotHeading(canvas, chart.chartElement(), symbol, name), context: {
                symbol, name, interval: survey ? 'quarter' : 'week', captured_at: new Date().toISOString(),
                visible_from: chartDay(visible?.from) ?? null, visible_to: chartDay(visible?.to) ?? null,
                moving_averages: averagesEnabled ? averages.filter(({period}) => period <= rows.length) : [],
                indicators: [], comparisons: comparisonSnapshot.current.map(value => ({...value})),
            }};
        };
        return () => {captureChart.current = null;};
    }, [chart, captureChart, symbol, name, survey, averages, averagesEnabled, rows.length]);

    const selectedIndex = hoveredIndex < 0 ? observations.length - 1 : hoveredIndex;
    const selected = observations[selectedIndex];
    const previous = observations[selectedIndex - 1]?.value;
    const rate = previous ? (selected.value - previous) / Math.abs(previous) * 100 : null;
    const detailed = quoteMode === 'tooltip';
    const quote = <dl className={`stock-price-chart-quote${detailed ? ' stock-price-chart-quote-detailed' : ''}`} data-market={market}>
        {!detailed && <div><dt>{t('stockAnalysis.day')}</dt><dd><time dateTime={selected.date}>{selected.date}</time></dd></div>}
        <div><dt>{detailed ? t('stockAnalysis.globalIndicators.bankCredit.value') : label}</dt>
            <dd>{formatValue(selected.value)}<ChartQuoteChange rate={rate}/></dd>
        </div>
        <MovingAverageValues lines={averageLines} index={selectedIndex} format={formatValue}/>
    </dl>;

    return <figure className="stock-price-chart stock-bank-credit-chart stock-market-colors" data-market={market} aria-label={label}>
        <StockComparison mainSymbol={symbol} mainName={name} bankCreditHistory={bankCreditHistory} snapshotComparisons={comparisonSnapshot} quoteMode={quoteMode}
            market={market} chart={chartRef} bars={rows} interval={survey ? 'quarter' : 'week'} revision={chart}
            directory={directory} hoveredDay={hover?.day} actionTarget={comparisonTarget} quoteTarget={comparisonQuoteTarget}
            onLayoutChange={() => setHover(undefined)}>
            <button type="button" className="modal-action-cancel" aria-pressed={averagesEnabled}
                onClick={preferences.toggle}>{t('stockAnalysis.movingAverage')}</button>
            {averagesEnabled && <span className="stock-chart-ma-legend">{averages.filter(({period}) => period <= rows.length)
                .map(({period, color}, index) => <span key={index} style={{color}}>{period}</span>)}</span>}
            <button type="button" className="modal-action-cancel" aria-pressed="true" aria-disabled="true">
                {t(survey ? 'stockAnalysis.globalIndicators.bankCredit.quarterly' : 'stockAnalysis.interval.week')}
            </button>
            <ChartDrawingTools measuring={measuring} drawingMode={drawingMode} rise={rise} fall={fall} hasOhlc={false}
                toggleMeasuring={() => {setDrawingMode(null); setMeasuring(current => !current);}}
                toggleDrawing={mode => {setMeasuring(false); setDrawingMode(current => current === mode ? null : mode);}}
                onUndo={() => {if (measuring) ruler.current?.undo(); else drawings.current?.undo();}}
                onClear={() => {ruler.current?.clear(); drawings.current?.clear();}}/>
            <button type="button" className="modal-action-cancel stock-chart-settings-button"
                onClick={() => setSettingsOpen(true)}><Settings size={16} aria-hidden="true"/>{t('stockAnalysis.chartSettings')}</button>
        </StockComparison>
        <div className="stock-chart-navigation">
            <div className="stock-chart-periods" role="group" aria-label={periodLabel}>
                <span>{periodLabel}</span>
                {RANGE_YEARS.map(option => <button type="button" className="modal-action-cancel"
                    key={option} aria-pressed={range === option} onClick={() => {
                        setRange(option);
                        setResetVersion(value => value + 1);
                    }}>{t(option === 0 ? 'stockAnalysis.chartTools.all' : 'stockAnalysis.globalIndicators.bankCredit.rangeYears', {years: option})}</button>)}
            </div>
            <ChartActions chart={chart} symbol={symbol} name={label} latestOffset={scale => {
                const last = observations.length - 1;
                if (last < 1) return 0;
                const right = scale.timeToCoordinate(observations[last].date);
                const previous = scale.timeToCoordinate(observations[last - 1].date);
                const spacing = right != null && previous != null ? right - previous : 0;
                return spacing > 0 ? Math.min(0, CHART_EDGE_PADDING / spacing - 0.5) : 0;
            }} onReset={() => setResetVersion(value => value + 1)}/>
        </div>
        {quoteMode === 'header' && quote}
        <div className="stock-chart-plot stock-bank-credit-plot">
            <div ref={container} className="stock-bank-credit-canvas"/>
            {detailed && hover && hoveredIndex >= 0 && !settingsOpen && !measuring && !drawingMode &&
                <ChartQuoteTooltip point={hover} className="stock-chart-quote-tooltip-with-comparisons">
                    <div className="stock-chart-quote-heading"><strong>{label}</strong><time dateTime={selected.date}>{selected.date}</time></div>
                    {quote}
                    <div ref={setComparisonQuoteTarget}/>
                </ChartQuoteTooltip>}
        </div>
        {preferences.failed && <button type="button" className="modal-action-cancel" onClick={preferences.retry}>
            {t('stockAnalysis.chartSyncFailed')}
        </button>}
        {settingsOpen && <ChartSettings averages={averages} quoteMode={quoteMode} onClose={() => setSettingsOpen(false)}
            onSave={(values, mode) => {
                preferences.save(values, mode);
                setSettingsOpen(false);
            }}/>}
    </figure>;
}
