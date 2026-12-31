import ProfileTooltip from './ProfileTooltip';
import {attachPriceOverlay, type profileDetails} from './priceOverlay';
import {stockDateWithWeekday} from './formatStockDate';
import PatternHelp from './PatternHelp';
import {analyzePatterns} from './levelStrength';
import LevelDetails from './LevelDetails';
import {PATTERNS, type Pattern} from './chartPatterns';
import {patternOverlay} from './patternOverlay';
import {chartLocalization} from './chartLocalization';
import {chartPeriodRange, periodViewport} from './chartPeriodRange';
import useChartPreferences from './useChartPreferences';
import ChartDrawingLibrary from './ChartDrawingLibrary';
import {chartMarkStore, type ChartMarks} from './chartDrawingSet';
import ChartDrawingTools from './ChartDrawingTools';
import {addChartSnapshotHeading, drawChartIndicatorLegends, type ChartSnapshotContext, type ChartSnapshot} from './chartSnapshot';
import {attachBandFill} from './chartBandFill';
import {isPriceOverlay, OVERLAY_INDICATORS, type OverlayIndicator} from './overlayIndicators';
import IndicatorSettingsDialog from './IndicatorSettingsDialog';
import IndicatorLegends from './IndicatorLegends';
import {readIndicatorSettings, INDICATOR_SETTINGS_KEY} from './indicatorSettings';
import {useEffect, useMemo, useRef, useState, type RefObject} from 'react';
import {CandlestickSeries, CrosshairMode, createChart, HistogramSeries, LineSeries, LineStyle, type AutoscaleInfoProvider, type IChartApi, type ISeriesApi, type MouseEventParams} from 'lightweight-charts';
import {ListX, Pencil, PencilLine, Settings} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {stockAnalysis, type DailyPrice, type StockMarket, type StockMemo, type StockMemoDraft, type StockSymbol} from '../../services/stockAnalysis';
import StockComparison from './StockComparison';
import {chartPriceFormat, crosshairPriceFormatter} from './chartPriceFormat';
import {chartActivityFormatter, chartActivityScale} from './chartActivityFormat';
import CustomSelect from '../CustomSelect/CustomSelect';
import {calculateIndicator, INDICATORS, type Indicator} from './technicalIndicators';

import {Tooltip} from '../common/Tooltip/Tooltip';
import StockMemoDialog from './StockMemoDialog';
import useStockMemoMarkers from './useStockMemoMarkers';
import ChartSettings from './ChartSettings';
import ChartQuoteTooltip, {type ChartHoverPoint} from './ChartQuoteTooltip';
import ChartQuoteDetails from './ChartQuoteDetails';
import useVyvowTokenStatus from '../../hooks/useVyvowTokenStatus';
import {marketBreadthIndex, rsBenchmark} from './relativeStrength';
import useRelativeStrength from './useRelativeStrength';
import {chartActivityField, periodKey, INTERVALS, movingAverage, type ChartInterval} from './chartData';
import {attachChartRuler, chartDay} from './chartRuler';
import {attachChartDrawings, type DrawingMode} from './chartDrawings';
import ChartPeriodShortcuts from './ChartPeriodShortcuts';
import {useChartPeriod} from './useChartPeriod';
import MovingAverageLegend from './MovingAverageLegend';
import ChartActions from './ChartActions';

interface Props {
    closeOnly?: boolean;
    backtest?: boolean;
    fitBacktest?: boolean;
    targetDay?: string;
    targetPrice?: number;
    buyDay?: string;
    sellDay?: string;
    captureChart: RefObject<(() => ChartSnapshot) | null>;
    autoRefreshEnabled: boolean;
    refreshSeconds: number;
    manualRefreshVersion: number;
    exchange?: StockSymbol['exchange'];
    history?: DailyPrice[];
    requestHistory: () => void;
    symbol: string;
    name: string;
    rows: DailyPrice[];
    interval: ChartInterval;
    onIntervalChange: (value: ChartInterval) => void;
    loadOlder?: () => void;
    market: StockMarket;
    colorMarket?: StockMarket;
    label: string;
    directory: StockSymbol[];
    directoryMarket: StockMarket;
    comparisonTarget: HTMLDivElement | null;
}

const MARKET_COLORS = {KR: {rise: '#e64c52', fall: '#2878da'}, US: {rise: '#30ad69', fall: '#e64c52'}, JP: {rise: '#e64c52', fall: '#30ad69'}, TW: {rise: '#e64c52', fall: '#30ad69'}, HK: {rise: '#30ad69', fall: '#e64c52'}, CN: {rise: '#e64c52', fall: '#30ad69'}};
const includeZero: AutoscaleInfoProvider = base => {
    const info = base();
    if (!info?.priceRange) return info;
    const {minValue, maxValue} = info.priceRange;
    return {...info, priceRange: {minValue: Math.min(0, minValue), maxValue: Math.max(0, maxValue)}};
};

const TOOLS_OPEN_KEY = 'vyact:stock-analysis:chart-tools-open';
const PATTERN_STORAGE_KEY = 'vyact:stock-analysis:patterns';
const INDICATOR_STORAGE_KEY = 'vyact:stock-analysis:indicators';



export default function StockPriceChart({closeOnly = false, backtest, fitBacktest, targetDay, targetPrice, buyDay, sellDay, symbol, name, rows, exchange, history, requestHistory, interval, onIntervalChange, loadOlder, market, colorMarket = market, label, directory, directoryMarket, comparisonTarget, refreshSeconds, manualRefreshVersion, autoRefreshEnabled, captureChart}: Props) {
    const {t, i18n} = useTranslation('main');
    const container = useRef<HTMLDivElement>(null);
    const drawings = useRef<ReturnType<typeof attachChartDrawings> | null>(null);
    const markStore = useRef<ReturnType<typeof chartMarkStore> | null>(null);
    const period = useChartPeriod(interval, backtest);
    const marksByInterval = useRef<Partial<Record<ChartInterval, ChartMarks>>>({});
    const [marksHidden, setMarksHidden] = useState(false);
    const [drawingMode, setDrawingMode] = useState<DrawingMode>(null);
    const [drawingInProgress, setDrawingInProgress] = useState(false);
    const [measurementInProgress, setMeasurementInProgress] = useState(false);
    const ruler = useRef<ReturnType<typeof attachChartRuler> | null>(null);
    const chart = useRef<IChartApi | null>(null);
    const [comparisonQuoteTarget, setComparisonQuoteTarget] = useState<HTMLDivElement | null>(null);
    const roundCursor = useRef<ReturnType<typeof attachPriceOverlay>['setCursor'] | null>(null);
    const [chartInstance, setChartInstance] = useState<IChartApi | null>(null);
    const priceSeries = useRef<ISeriesApi<'Candlestick' | 'Line'> | null>(null);
    const averages = useRef<ISeriesApi<'Line'>[]>([]);
    const savedRange = useRef<{from: number; to: number} | null>(null);
    const savedRangeInterval = useRef<ChartInterval>('day');
    const crosshairPosition = useRef<{day: string; price: number} | null>(null);
    const [patterns, setPatterns] = useState<Pattern[]>(() => {
        try {
            const saved: unknown = JSON.parse(localStorage.getItem(PATTERN_STORAGE_KEY) ?? '[]');
            return Array.isArray(saved) ? PATTERNS.filter(value => saved.includes(value)) : [];
        } catch {return [];}
    });
    const savePatterns = (next: Pattern[]) => {
        setPatterns(next);
        try {localStorage.setItem(PATTERN_STORAGE_KEY, JSON.stringify(next));} catch { /* Retain session selection. */ }
    };
    const [selectedIndicators, setIndicators] = useState<Indicator[]>(() => {
        try {
            const saved: unknown = JSON.parse(localStorage.getItem(INDICATOR_STORAGE_KEY) ?? '[]');
            return Array.isArray(saved) ? INDICATORS.filter(value => saved.includes(value)) : [];
        } catch {return [];}
    });
    const [indicatorSettings, setIndicatorSettings] = useState(readIndicatorSettings);
    const [indicatorSettingsOpen, setIndicatorSettingsOpen] = useState(false);
    const preferences = useChartPreferences();
    const {quoteMode, averages: movingAverages, enabled: maEnabled} = preferences;
    const [hoverPoint, setHoverPoint] = useState<ChartHoverPoint & {price: number | null; axisWidth: number; profile?: ReturnType<typeof profileDetails>}>();
    const [hoveredDay, setHoveredDay] = useState<string>();
    const [returnMode, setReturnMode] = useState(false);
    const [resetVersion, setResetVersion] = useState(0);
    const [measuring, setMeasuring] = useState(false);
    const [toolsOpen, setToolsOpen] = useState(() => {
        try {return localStorage.getItem(TOOLS_OPEN_KEY) !== 'false';} catch {return true;}
    });
    const toggleTools = () => {
        const next = !toolsOpen;
        setToolsOpen(next);
        setMeasuring(false);
        setDrawingMode(null);
        try {localStorage.setItem(TOOLS_OPEN_KEY, String(next));} catch { /* Keep the current session usable. */ }
    };
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [memos, setMemos] = useState<StockMemo[]>([]);
    const [memosReady, setMemosReady] = useState(false);
    const [memoLoadFailed, setMemoLoadFailed] = useState(false);
    const [memoRequest, setMemoRequest] = useState(0);
    const [memoDialog, setMemoDialog] = useState<{day: string; editing: boolean}>();
    const locale = i18n.resolvedLanguage;
    const precision = market === 'KR' && !closeOnly ? 0 : 2;
    const formatCrosshair = useMemo(() => crosshairPriceFormatter(locale, precision), [locale, precision]);
    const {rise, fall} = MARKET_COLORS[colorMarket];
    const benchmark = rsBenchmark(market, symbol, exchange ?? (market === 'KR' ? directory.find(item => item.symbol === symbol)?.exchange : undefined));
    const hasToken = useVyvowTokenStatus(market === 'KR');
    const breadthIndex = marketBreadthIndex(market, symbol, hasToken, benchmark);
    const available = useMemo(() => INDICATORS.filter(kind => !(returnMode && isPriceOverlay(kind)) && (kind !== 'rs' || benchmark) && (kind !== 'adl' || breadthIndex)), [benchmark, breadthIndex, returnMode]);
    const indicators = useMemo(() => selectedIndicators.filter(kind => available.includes(kind)), [available, selectedIndicators]);
    const showRs = indicators.includes('rs');
    const showAdl = indicators.includes('adl');
    const bars = useRelativeStrength(symbol, showAdl ? breadthIndex?.symbol : showRs ? benchmark?.symbol : undefined, rows, interval,
        history, requestHistory, interval === 'day' ? indicatorSettings.rs.days : indicatorSettings.rs.weeks, manualRefreshVersion, autoRefreshEnabled, showRs, showAdl);
    const averageLines = useMemo(() => maEnabled && !returnMode
        ? movingAverages.map(entry => ({...entry, points: movingAverage(bars, entry.period)})) : [],
    [bars, movingAverages, maEnabled, returnMode]);
    const activityField = chartActivityField(rows);
    const hasActivity = rows.some(row => (row[activityField] ?? 0) > 0);
    const chartRevision = useMemo(() => ({locale, market, t, indicators, indicatorSettings, returnMode}), [locale, market, t, indicators, indicatorSettings, returnMode]);
    const comparisonSnapshot = useRef<ChartSnapshotContext['comparisons']>([]);
    const snapshotSettings = useRef({symbol, name, interval, averageLines, indicators, indicatorSettings, returnMode});
    snapshotSettings.current = {symbol, name, interval, averageLines, indicators, indicatorSettings, returnMode};
    const hitDay = targetDay ?? (targetPrice && buyDay && sellDay
        ? (interval === 'day' ? rows : history)?.find(bar => bar.day >= buyDay && bar.day <= sellDay && bar.high >= targetPrice)?.day
        : undefined);
    const targetMarker = useRef<HTMLDivElement>(null);
    const sellMarker = useRef<HTMLDivElement>(null);
    const buyMarker = useRef<HTMLDivElement>(null);
    const latestBars = useRef(bars);
    latestBars.current = bars;
    const updateChartData = useRef<((rows: DailyPrice[]) => void) | null>(null);
    const hoveredIndex = bars.findIndex(row => row.day === hoveredDay);
    const quoteIndex = hoveredIndex < 0 ? bars.length - 1 : hoveredIndex;
    const quote = bars[quoteIndex];
    const previousQuote = bars[quoteIndex - 1];

    useEffect(() => {
        const node = container.current;
        if (!node) return;
        const bars = latestBars.current;
        const dataUpdates: ((rows: DailyPrice[]) => void)[] = [];
        const sameInterval = savedRangeInterval.current === interval;
        const previousCrosshair = sameInterval ? crosshairPosition.current : null;
        if (!sameInterval) crosshairPosition.current = null;
        let restoringCrosshair = true;
        const instance = createChart(node, {
            autoSize: true,
            leftPriceScale: {visible: returnMode, borderVisible: false},
            rightPriceScale: {visible: !returnMode},
            defaultVisiblePriceScaleId: returnMode ? 'left' : 'right',
            crosshair: {mode: CrosshairMode.Normal},
            layout: {attributionLogo: false},
            localization: chartLocalization(locale),
            timeScale: {rightOffset: 0, fixLeftEdge: true, fixRightEdge: true, lockVisibleTimeRangeOnResize: buyDay !== undefined},
        });
        chart.current = instance;
        captureChart.current = () => {
            const settings = snapshotSettings.current;
            const visible = instance.timeScale().getVisibleRange();
            const canvas = instance.takeScreenshot(true, false);
            drawChartIndicatorLegends(canvas, instance.chartElement());
            return {canvas: addChartSnapshotHeading(canvas, instance.chartElement(), settings.symbol, settings.name), context: {
                symbol: settings.symbol, name: settings.name, interval: settings.interval,
                comparison_mode: settings.returnMode ? 'return' : 'price',
                captured_at: new Date().toISOString(),
                visible_from: visible ? chartDay(visible.from) ?? null : null,
                visible_to: visible ? chartDay(visible.to) ?? null : null,
                moving_averages: settings.averageLines.filter(line => line.points.length).map(({period, color}) => ({period, color})),
                indicators: settings.indicators.map(value => ({name: value, settings: {...settings.indicatorSettings[value]}})),
                comparisons: comparisonSnapshot.current.map(value => ({...value})),
            }};
        };
        setChartInstance(instance);
        let filterTicks: ReturnType<typeof attachPriceOverlay>['filterTicks'] | undefined;
        const priceFormat = chartPriceFormat(locale, precision);
        priceFormat.tickmarksFormatter = prices => filterTicks?.(prices, priceFormat.formatter) ?? prices.map(priceFormat.formatter);
        const series: ISeriesApi<'Candlestick' | 'Line'> = closeOnly ? instance.addSeries(LineSeries, {
            priceScaleId: 'right', visible: !returnMode, color: '#5495ed', lineWidth: 2, priceFormat,
        }) : instance.addSeries(CandlestickSeries, {
            priceScaleId: 'right', visible: !returnMode, upColor: rise, downColor: fall,
            borderVisible: false, wickUpColor: rise, wickDownColor: fall,
            priceFormat,
        });
        priceSeries.current = series;
        const updatePrices = (rows: DailyPrice[]) => series.setData(rows.map(({day, open, high, low, close}) =>
            closeOnly ? {time: day, value: close} : {time: day, open, high, low, close}));
        updatePrices(bars);
        dataUpdates.push(updatePrices);
        if (hasActivity) {
            const volumes = instance.addSeries(HistogramSeries, {
                priceFormat: {type: 'volume'}, priceLineVisible: false, lastValueVisible: false,
            }, 1);
            const activityFormatter = chartActivityFormatter(market);
            let activityScale = 1;
            let latestActivity: {value: number; color: string} | undefined;
            const activityLabel = t(activityField === 'tradingValue' ? 'stockAnalysis.history.tradingValue' : 'stockAnalysis.volume');
            volumes.attachPrimitive({priceAxisViews: () => latestActivity ? [{
                coordinate: () => volumes.priceToCoordinate(latestActivity!.value) ?? 0,
                text: () => activityLabel,
                textColor: () => '#ffffff',
                backColor: () => latestActivity!.color,
                tickVisible: () => false,
            }] : []});
            const updateVolumes = (rows: DailyPrice[]) => {
                const scale = chartActivityScale(rows.map(row => row[activityField]));
                if (scale !== activityScale) {
                    activityScale = scale;
                    volumes.applyOptions({priceFormat: scale === 1 ? {type: 'volume'} : {
                        type: 'custom', minMove: 1 / scale,
                        formatter: (value: number) => activityFormatter.format(value * scale),
                    }});
                }
                latestActivity = undefined;
                const data = rows.map(row => {
                    const value = row[activityField];
                    if (value == null || !Number.isFinite(value)) return {time: row.day};
                    const activity = {value: value / scale, color: row.close >= row.open ? rise : fall};
                    latestActivity = activity;
                    return {time: row.day, ...activity};
                });
                volumes.setData(data);
            };
            updateVolumes(bars);
            dataUpdates.push(updateVolumes);
            const [pricePane, volumePane] = instance.panes();
            pricePane.setStretchFactor(4);
            volumePane.setStretchFactor(1);
        }
        let profileHit: ReturnType<typeof attachPriceOverlay>['hitTest'] | undefined;
        let nextIndicatorPane = hasActivity ? 2 : 1;
        indicators.forEach(kind => {
            if (isPriceOverlay(kind)) {
                const overlay = attachPriceOverlay(instance, series, kind, bars, indicatorSettings[kind], precision, locale, closeOnly ? undefined : market);
                if (kind === 'volumeProfile') profileHit = overlay.hitTest;
                else {
                    roundCursor.current = overlay.setCursor;
                    filterTicks = overlay.filterTicks;
                }
                dataUpdates.push(overlay.update);
                return;
            }
            const overlay = OVERLAY_INDICATORS.includes(kind as OverlayIndicator);
            const pane = overlay ? 0 : nextIndicatorPane++;
            const indicatorSeries: (ISeriesApi<'Line'> | ISeriesApi<'Histogram'>)[] = [];
            let updateBand: ReturnType<typeof attachBandFill> | undefined;
            const updateIndicator = (bars: DailyPrice[]) => {
                const lines = calculateIndicator(kind, bars, indicatorSettings);
                    const times = bars.map(row => row.day);
                    while (times.length < Math.max(...lines.map(line => line.values.length)) && times.length) {
                        const date = new Date(times[times.length - 1]);
                        if (interval === 'month') date.setUTCMonth(date.getUTCMonth() + 1, 1);
                        else if (interval === 'year') date.setUTCFullYear(date.getUTCFullYear() + 1, 0, 1);
                        else {
                            date.setUTCDate(date.getUTCDate() + (interval === 'week' ? 7 : 1));
                            if (interval === 'day') while ([0, 6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() + 1);
                        }
                        times.push(date.toISOString().slice(0, 10));
                    }
                lines.forEach((definition, definitionIndex) => {
                    const options = {
                        color: definition.color, priceLineVisible: false, lastValueVisible: false,
                        priceScaleId: overlay ? 'right' : undefined,
                        title: '', visible: !overlay || !returnMode,
                        crosshairMarkerVisible: !overlay,
                        ...(kind === 'rs' ? {autoscaleInfoProvider: includeZero} : {}),
                        priceFormat: {type: 'custom' as const, minMove: .01, formatter: (value: number) => new Intl.NumberFormat(locale, {notation: 'compact', maximumFractionDigits: 2}).format(value)},
                    };
                    const data = times.map((time, index) => definition.values[index] == null ? {time} : {
                        time, value: definition.values[index]!,
                        ...(definition.histogram ? {color: definition.values[index]! >= 0 ? rise : fall} : {}),
                    });
                    const existing = indicatorSeries[definitionIndex];
                    if (existing) {existing.setData(data); return;}
                    if (definition.histogram) {
                        const histogram = instance.addSeries(HistogramSeries, options, pane);
                        histogram.setData(data);
                        indicatorSeries.push(histogram);
                    }
                    else {
                        const line = instance.addSeries(LineSeries, {...options, lineVisible: !definition.hidden, lineWidth: 1, ...(kind === 'bollinger' && definition === lines[0] ? {lineStyle: 2} : {}), ...(kind === 'sar' ? {lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 2} : {})}, pane);
                        line.setData(data);
                        indicatorSeries.push(line);
                        const settings = indicatorSettings[kind];
                        const levels = kind === 'rsi' || kind.includes('Stochastic') ? [settings.lower, settings.upper] : kind === 'adx' ? [settings.threshold] : kind === 'rs' ? [0] : [];
                        if (!overlay) line.priceScale().applyOptions({scaleMargins: {top: .25, bottom: .1}});
                        if (definition === lines[0]) levels.forEach(price => line.createPriceLine({price, color: '#88888880', lineWidth: 1, lineStyle: 2, axisLabelVisible: false}));
                    }
                });
                if (kind === 'bollinger' || (kind === 'ichimoku' && indicatorSettings.ichimoku.cloud && !returnMode)) {
                    const upper = lines[kind === 'bollinger' ? 1 : 2].values;
                    const lower = lines[kind === 'bollinger' ? 2 : 3].values;
                    const points = times.map((time, index) => ({time, upper: upper[index] ?? null, lower: lower[index] ?? null}));
                    if (updateBand) updateBand(points);
                    else updateBand = attachBandFill(instance, series, points,
                        kind === 'bollinger' ? {positive: 'rgba(125,159,230,.10)', negative: 'rgba(125,159,230,.10)'} :
                            {positive: 'rgba(69,181,142,.14)', negative: 'rgba(215,121,146,.14)'});
                }
            };
            updateIndicator(bars);
            dataUpdates.push(updateIndicator);
            if (!overlay) instance.panes()[pane]?.setStretchFactor(1);
            const element = instance.panes()[pane]?.getHTMLElement();
            if (element) element.style.position = 'relative';
        });
        instance.panes()[0].setStretchFactor(4);
        const initialPaneFactors = instance.panes().map(pane => pane.getStretchFactor());
        const resetPaneHeights = (event: MouseEvent) => {
            if (!(event.target instanceof Element)) return;
            const separator = event.target.closest('td[colspan="3"] [style*="cursor: row-resize"]');
            if (!separator || !node.contains(separator)) return;
            event.preventDefault();
            event.stopPropagation();
            instance.panes().forEach((pane, index) => pane.setStretchFactor(initialPaneFactors[index]));
        };
        node.addEventListener('dblclick', resetPaneHeights, true);
        const onCrosshairMove = ({time, point, paneIndex, sourceEvent}: MouseEventParams) => {
            if (restoringCrosshair) return;
            const profile = point && paneIndex === 0 ? profileHit?.(sourceEvent?.localX ?? point.x, sourceEvent?.localY ?? point.y) : undefined;
            const inside = point && (time || profile) && point.x >= 0 && point.y >= 0
                && point.x < node.clientWidth && point.y < node.clientHeight;
            const day = inside && time ? chartDay(time) : undefined;
            const price = inside && paneIndex === 0 ? series.coordinateToPrice(point.y) : null;
            crosshairPosition.current = day && price !== null ? {day, price} : null;
            setHoveredDay(day);
            setHoverPoint(inside ? {
                price,
                profile,
                axisWidth: instance.priceScale('right').width(),
                x: (time ? instance.timeScale().timeToCoordinate(time) ?? point.x : point.x) + instance.priceScale('left').width(),
                y: point.y,
                chartWidth: node.clientWidth,
                chartHeight: node.clientHeight,
            } : undefined);
        };
        instance.subscribeCrosshairMove(onCrosshairMove);
        const percent = new Intl.NumberFormat(locale, {style: 'percent', maximumFractionDigits: 2});
        const number = new Intl.NumberFormat(locale);
        const measurement = attachChartRuler(instance, series, bars, (change, periods, difference) => {
            const direction = change < 0 ? '▼' : change > 0 ? '▲' : '•';
            const rate = percent.format(Math.abs(change));
            const value = `${series.priceFormatter().format(Math.abs(difference))} (${rate})`;
            return t('stockAnalysis.measureResult', {change: `${direction} ${value}`, periods: number.format(periods)});
        }, {rise, fall}, setMeasurementInProgress);
        ruler.current = measurement;
        const drawing = attachChartDrawings(instance, series, bars, setDrawingInProgress, locale,
            {rise, fall, baseLabel: t('stockAnalysis.chartTools.fibonacciBase')});
        drawings.current = drawing;
        const store = chartMarkStore(drawing, measurement);
        markStore.current = store;
        const previousMarks = marksByInterval.current[interval];
        if (previousMarks && !returnMode) store.restore(previousMarks);
        store.setHidden(marksHidden);
        updateChartData.current = rows => {
            const position = crosshairPosition.current;
            restoringCrosshair = true;
            try {
                dataUpdates.forEach(update => update(rows));
                measurement.setRows(rows);
                drawing.setRows(rows);
            } finally {restoringCrosshair = false;}
            if (position) instance.setCrosshairPosition(position.price, position.day, series);
        };
        const scale = instance.timeScale();
        const tradeIndex = (day?: string) => day ? bars.findIndex(bar => periodKey(bar.day, interval) === periodKey(day, interval)) : -1;
        const targetIndex = tradeIndex(hitDay);
        const target = targetMarker.current;
        const buyIndex = tradeIndex(buyDay);
        const sellIndex = tradeIndex(sellDay);
        const buy = buyMarker.current;
        const sell = sellMarker.current;
        const placeMarker = (marker: HTMLDivElement | null, index: number) => {
            if (!marker) return;
            const x = index < 0 ? null : scale.timeToCoordinate(bars[index].day);
            marker.hidden = x === null || x < 0 || x > scale.width();
            if (x !== null) marker.style.left = (x + instance.priceScale('left').width()) + 'px';
        };
        const positionMarkers = () => {
            placeMarker(target, targetIndex);
            placeMarker(buy, buyIndex);
            placeMarker(sell, sellIndex);
            if (buy && sell && !buy.hidden && !sell.hidden) {
                const buyLabel = buy.firstElementChild?.getBoundingClientRect();
                const sellLabel = sell.firstElementChild?.getBoundingClientRect();
                sell.classList.toggle('stacked', !!buyLabel && !!sellLabel && buyLabel.right > sellLabel.left && sellLabel.right > buyLabel.left);
            } else sell?.classList.remove('stacked');
            if (target && !target.hidden) {
                const hit = target.firstElementChild?.getBoundingClientRect();
                const exit = sell?.firstElementChild?.getBoundingClientRect();
                target.classList.toggle('lower', !!hit && !!exit && !!sell?.classList.contains('stacked')
                    && hit.right > exit.left && exit.right > hit.left);
            }
        };
        if (buy || sell || target) {
            scale.subscribeVisibleLogicalRangeChange(positionMarkers);
            scale.subscribeSizeChange(positionMarkers);
        }
        if (sameInterval && savedRange.current) {
            instance.timeScale().setVisibleLogicalRange(savedRange.current);
            savedRange.current = null;
        } else if (!fitBacktest && (!backtest || interval === 'day' || sellDay) && bars.length > 1) {
            scale.setVisibleLogicalRange(periodViewport(chartPeriodRange(bars, period.selected, sellDay).range));
        } else {
            instance.timeScale().fitContent();
        }
        positionMarkers();
        savedRange.current = null;
        const applyTheme = () => {
            const style = getComputedStyle(node);
            const color = (name: string) => style.getPropertyValue(name).trim();
            const border = color('--border');
            const crosshairLine = {
                style: LineStyle.Dashed,
                color: color('--stock-crosshair'),
                labelBackgroundColor: color('--stock-crosshair-label'),
            };
            instance.applyOptions({
                layout: {background: {color: color('--bg')}, textColor: color('--text'),
                    panes: {separatorColor: color('--info'), separatorHoverColor: 'transparent'}},
                grid: {vertLines: {visible: false}, horzLines: {color: border}},
                crosshair: {horzLine: crosshairLine, vertLine: crosshairLine},
                rightPriceScale: {borderColor: border},
                timeScale: {borderColor: border},
            });
        };
        applyTheme();
        const restoreCrosshairFrame = requestAnimationFrame(() => {
            restoringCrosshair = false;
            if (previousCrosshair && crosshairPosition.current === previousCrosshair) {
                instance.setCrosshairPosition(previousCrosshair.price, previousCrosshair.day, series);
            }
        });
        const themeObserver = new MutationObserver(applyTheme);
        themeObserver.observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
        return () => {
            cancelAnimationFrame(restoreCrosshairFrame);
            roundCursor.current = null;
            instance.unsubscribeCrosshairMove(onCrosshairMove);
            node.removeEventListener('dblclick', resetPaneHeights, true);
            themeObserver.disconnect();
            if (!returnMode) marksByInterval.current[interval] = store.snapshot();
            markStore.current = null;
            measurement.dispose();
            drawing.dispose();
            drawings.current = null;
            savedRange.current = instance.timeScale().getVisibleLogicalRange();
            savedRangeInterval.current = interval;
            if (buy || sell || target) {
                scale.unsubscribeVisibleLogicalRangeChange(positionMarkers);
                scale.unsubscribeSizeChange(positionMarkers);
            }
            instance.remove();
            updateChartData.current = null;
            ruler.current = null;
            chart.current = null;
            captureChart.current = null;
            priceSeries.current = null;
            averages.current = [];
        };
    }, [closeOnly, backtest, fitBacktest, buyDay, sellDay, hitDay, interval, market, precision, locale, t, rise, fall, indicators, indicatorSettings, captureChart, activityField, hasActivity, symbol, returnMode]);

    const analysis = useMemo(() => !returnMode && patterns.length ? analyzePatterns(bars, patterns) : null,
        [bars, patterns, returnMode]);
    useEffect(() => {
        const series = priceSeries.current;
        if (!chartInstance || chart.current !== chartInstance || !series || !analysis) return;
        const overlay = patternOverlay(chartInstance, series, bars, patterns, analysis);
        series.attachPrimitive(overlay);
        return () => {
            if (chart.current === chartInstance) series.detachPrimitive(overlay);
        };
    }, [chartInstance, bars, patterns, analysis]);

    const previousBars = useRef({bars, interval});
    useEffect(() => {
        const previous = previousBars.current;
        previousBars.current = {bars, interval};
        const scale = chart.current?.timeScale();
        const offset = previous.interval === interval && previous.bars.length && bars[0]?.day < previous.bars[0].day
            ? bars.findIndex(row => row.day === previous.bars[0].day) : 0;
        const range = offset > 0 ? scale?.getVisibleLogicalRange() : null;
        updateChartData.current?.(bars);
        if (range && period.selected !== 0) {
            scale?.setVisibleLogicalRange({from: range.from + offset, to: range.to + offset});
        }
    }, [bars, interval]);

    useEffect(() => {
        const instance = chart.current;
        if (!instance) return;
        for (const series of averages.current.splice(averageLines.length)) instance.removeSeries(series);
        averageLines.forEach(({points, color}, index) => {
            const series = averages.current[index] ?? instance.addSeries(LineSeries, {
                lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false,
            });
            averages.current[index] = series;
            series.applyOptions({color});
            series.setData(points);
        });
    }, [averageLines, interval, market, locale, t, indicators, indicatorSettings, returnMode, activityField, hasActivity, symbol, captureChart, rise, fall]);

    useEffect(() => {
        const activeDrawingMode = !returnMode && !settingsOpen && !indicatorSettingsOpen && !memoDialog ? drawingMode : null;
        const rulerEnabled = !returnMode && measuring && !settingsOpen && !indicatorSettingsOpen && !memoDialog;
        drawings.current?.setMode(activeDrawingMode);
        ruler.current?.setEnabled(rulerEnabled);
    }, [bars, interval, market, locale, t, measuring, drawingMode, returnMode, settingsOpen, memoDialog, indicators, indicatorSettings, indicatorSettingsOpen]);

    useEffect(() => {
        const controller = new AbortController();
        stockAnalysis.memos(symbol, controller.signal).then(entries => {
            if (!controller.signal.aborted) {
                setMemos(entries);
                setMemosReady(true);
            }
        }).catch(() => {
            if (!controller.signal.aborted) setMemoLoadFailed(true);
        });
        return () => controller.abort();
    }, [symbol, memoRequest]);

    useEffect(() => {
        const instance = chart.current;
        if (!instance || !memosReady || returnMode || measuring || drawingMode || settingsOpen || indicatorSettingsOpen || memoDialog) return;
        const days = new Set(bars.map(bar => bar.day));
        const openMemo: Parameters<IChartApi['subscribeDblClick']>[0] = ({time, paneIndex}) => {
            const day = chartDay(time);
            if (paneIndex === 0 && day && days.has(day)) setMemoDialog({day, editing: true});
        };
        instance.subscribeDblClick(openMemo);
        return () => {
            if (chart.current === instance) instance.unsubscribeDblClick(openMemo);
        };
    }, [bars, chartRevision, memosReady, measuring, drawingMode, settingsOpen, memoDialog, indicators, indicatorSettings, indicatorSettingsOpen]);

    const markers = useStockMemoMarkers(chart, priceSeries, bars, interval, memos, chartRevision);
    const selectedMemo = memos.find(memo => memo.day === memoDialog?.day);
    const formatMemoDay = stockDateWithWeekday(locale);
    const saveMemo = async (draft: StockMemoDraft) => {
        if (!memoDialog) return;
        const memo = await stockAnalysis.saveMemo(symbol, memoDialog.day, draft);
        setMemos(previous => [...previous.filter(entry => entry.day !== memo.day), memo].sort((a, b) => a.day.localeCompare(b.day)));
        setMemoDialog(selectedMemo ? {day: memo.day, editing: false} : undefined);
    };

    const hoverPrice = hoverPoint?.price;
    const profileEnabled = !drawingMode && !measuring && !settingsOpen && !memoDialog && indicators.includes('volumeProfile');
    const currentProfile = profileEnabled ? hoverPoint?.profile : undefined;
    // Bridge brief gaps between unequal bars without delaying a direct move to another bin.
    const [previousProfile, setPreviousProfile] = useState<typeof currentProfile>();
    const insideChart = Boolean(hoverPoint);
    useEffect(() => {
        if (currentProfile || !insideChart || !profileEnabled) {
            setPreviousProfile(currentProfile);
            return;
        }
        const timer = window.setTimeout(() => setPreviousProfile(undefined), 150);
        return () => window.clearTimeout(timer);
    }, [currentProfile, insideChart, profileEnabled]);
    const profile = profileEnabled && insideChart ? currentProfile ?? previousProfile : undefined;
    const zone = !profile && hoverPrice != null && !drawingMode && !measuring && !settingsOpen && !memoDialog
        ? analysis?.zones.filter(item => hoveredIndex >= item.start && hoveredIndex <= item.end &&
            Math.abs(hoverPrice - item.price) <= item.width)
            .sort((a, b) => Math.abs(a.price - hoverPrice) - Math.abs(b.price - hoverPrice) || Number(a.historical) - Number(b.historical))[0]
        : undefined;
    const crosshairLabel = hoverPoint && hoverPoint.price !== null && !returnMode &&
        !measuring && !drawingMode
        ? formatCrosshair(hoverPoint.price, bars[bars.length - 1]?.close) : undefined;
    const cursorY = crosshairLabel ? hoverPoint?.y : undefined;
    const withChange = Boolean(crosshairLabel?.change);
    useEffect(() => {
        roundCursor.current?.(cursorY, withChange);
    }, [chartInstance, cursorY, withChange]);
    return <section className="stock-price-chart" aria-label={label}>
        <StockComparison mainSymbol={symbol} mainName={name} returnMode={returnMode} onReturnModeChange={setReturnMode} snapshotComparisons={comparisonSnapshot} manualRefreshVersion={manualRefreshVersion} refreshSeconds={refreshSeconds} autoRefreshEnabled={autoRefreshEnabled} quoteMode={quoteMode} market={market} colorMarket={colorMarket} chart={chart} bars={bars} interval={interval} revision={chartInstance} directory={directory} directoryMarket={directoryMarket} hoveredDay={hoveredDay} actionTarget={comparisonTarget} quoteTarget={comparisonQuoteTarget}
            onLayoutChange={() => {setHoveredDay(undefined); setHoverPoint(undefined);}}>
            <button type="button" className="modal-action-cancel" aria-pressed={maEnabled}
                    onClick={preferences.toggle}>{t('stockAnalysis.movingAverage')}</button>
            <MovingAverageLegend averages={averageLines.filter(line => line.points.length)}/>
            {INTERVALS.map(value => <button key={value} type="button" className="modal-action-cancel"
                aria-pressed={interval === value} onClick={() => {setHoveredDay(undefined); onIntervalChange(value);}}>
                {t(`stockAnalysis.interval.${value}`)}
            </button>)}
            <ChartPeriodShortcuts {...period} sellDay={fitBacktest ? undefined : sellDay} loadOlder={loadOlder} chart={chartInstance} bars={bars} resetVersion={resetVersion}/>
            <ChartActions bars={bars} chart={chartInstance} symbol={symbol} captureChart={captureChart} onReset={() => {
                chart.current?.priceScale('right').applyOptions({autoScale: true});
                chart.current?.priceScale('left').applyOptions({autoScale: true});
                chart.current?.panes().forEach((pane, index) => pane.setStretchFactor(index === 0 ? 4 : 1));
                setResetVersion(value => value + 1);
            }}/>
            <button type="button" className="modal-action-cancel stock-chart-settings-button"
                    onClick={() => setSettingsOpen(true)}><Settings size={16}/>{t('stockAnalysis.chartSettings')}</button>
            <button type="button" className="modal-action-cancel stock-chart-tools-toggle" aria-expanded={toolsOpen}
                    aria-label={t('stockAnalysis.analysisTools')} data-tooltip-disabled="" onClick={toggleTools}>
                <PencilLine aria-hidden="true" strokeWidth={1.8}/>
            </button>
        </StockComparison>
        <div hidden={!toolsOpen} className="stock-price-chart-toolbar stock-chart-analysis-tools">
            <ChartDrawingTools showPriceDifference measuring={measuring} drawingMode={drawingMode} rise={rise} fall={fall} disabled={returnMode || marksHidden}
                toggleMeasuring={() => {setDrawingMode(null); setMeasuring(value => !value);}}
                toggleDrawing={mode => {setMeasuring(false); setDrawingMode(current => current === mode ? null : mode);}}
                onUndo={() => {if (measuring) ruler.current?.undo(); else drawings.current?.undo();}}
                onClear={() => {ruler.current?.clear(); drawings.current?.clear();}}/>
            <ChartDrawingLibrary symbol={symbol} interval={interval} chart={chartInstance} store={markStore}
                bars={bars} loadOlder={loadOlder}
                changeInterval={onIntervalChange} disabled={returnMode} hidden={marksHidden}
                toggleHidden={() => {
                    setMeasuring(false);
                    setDrawingMode(null);
                    markStore.current?.setHidden(!marksHidden);
                    setMarksHidden(!marksHidden);
                }}/>
            <CustomSelect showGroupLabels portalWidthBoundaryRef={container} dropdownClassName="stock-indicator-dropdown" className="stock-indicator-select" value="" selectedValues={indicators}
                placeholder={t('stockAnalysis.indicatorSelect', {count: indicators.length})}
                ariaLabel={t('stockAnalysis.indicatorSelect', {count: indicators.length})}
                options={[...OVERLAY_INDICATORS.filter(kind => available.includes(kind)), ...available.filter(value => !OVERLAY_INDICATORS.includes(value as OverlayIndicator))].map(value => ({value, label: t(`stockAnalysis.indicators.${value}`), group: t(OVERLAY_INDICATORS.includes(value as OverlayIndicator) ? 'stockAnalysis.overlayGroup' : 'stockAnalysis.panelGroup')}))}
                footer={closeDropdown => <div className="stock-indicator-menu-actions">
                    <button type="button" className="modal-action-cancel" aria-label={t('stockAnalysis.indicatorClearAll')} disabled={!indicators.length} onClick={() => {
                        closeDropdown();
                        savedRange.current = chart.current?.timeScale().getVisibleLogicalRange() ?? null;
                        setIndicators([]);
                        try {localStorage.setItem(INDICATOR_STORAGE_KEY, '[]');} catch { /* Retain session selection. */ }
                    }}><ListX size={16} aria-hidden="true"/></button>
                    <button type="button" className="modal-action-cancel" aria-label={t('stockAnalysis.indicatorSettings')} onClick={() => {closeDropdown(); setIndicatorSettingsOpen(true);}}><Settings size={16} aria-hidden="true"/></button>
                </div>}
                closeOnSelect={false} portal onChange={value => {
                    if (!available.includes(value as Indicator)) return;
                    savedRange.current = chart.current?.timeScale().getVisibleLogicalRange() ?? null;
                    const next = selectedIndicators.includes(value as Indicator) ? selectedIndicators.filter(item => item !== value) : [...selectedIndicators, value as Indicator];
                    setIndicators(next);
                    try {localStorage.setItem(INDICATOR_STORAGE_KEY, JSON.stringify(next));} catch { /* Retain session selection. */ }
                }}/>
            <CustomSelect dropdownClassName="stock-indicator-dropdown stock-pattern-dropdown" className="stock-indicator-select" value="" selectedValues={patterns}
                renderOption={({value, label}, selected) => <>
                    <PatternHelp title={label} pattern={value as Pattern}/>
                    <span className="custom-select-item-copy"><span className="custom-select-item-label">{label}</span></span>
                    {selected && <span className="custom-select-check">✓</span>}
                </>}
                placeholder={t('stockAnalysis.patternSelect', {count: patterns.length})} disabled={returnMode}
                ariaLabel={t('stockAnalysis.patternSelect', {count: patterns.length})}
                options={PATTERNS.map(value => ({value, label: t(`stockAnalysis.patterns.${value}`)}))}
                footer={close => <div className="stock-indicator-menu-actions">
                    <button type="button" className="modal-action-cancel" aria-label={t('stockAnalysis.patternClear')} disabled={!patterns.length}
                        onClick={() => {close(); savePatterns([]);}}><ListX size={16} aria-hidden="true"/></button>
                </div>}
                closeOnSelect={false} portal onChange={value => {
                    const pattern = PATTERNS.find(item => item === value);
                    if (pattern) savePatterns(patterns.includes(pattern) ? patterns.filter(item => item !== pattern) : [...patterns, pattern]);
                }}/>
        </div>
        {!returnMode && quote && <div className="stock-snapshot-quote" hidden={quoteMode !== 'header'}>
            <ChartQuoteDetails closeOnly={closeOnly} lines={averageLines} quoteIndex={quoteIndex} quote={quote} previous={previousQuote}
                market={market} colorMarket={colorMarket} showActivity={hasActivity}/>
        </div>}
        {memoLoadFailed && <div className="stock-memo-error" role="alert">
            {t('stockAnalysis.memoLoadError')}
            <button type="button" className="modal-action-cancel" onClick={() => {
                setMemoLoadFailed(false);
                setMemoRequest(value => value + 1);
            }}>{t('stockAnalysis.retry')}</button>
        </div>}
        <div className="stock-chart-plot">
            <div ref={container} className="stock-price-chart-canvas"/>
            {hoverPoint && crosshairLabel && <div className="stock-crosshair-price"
                style={{top: hoverPoint.y, width: hoverPoint.axisWidth}}>
                <span>{crosshairLabel.price}</span>
                {crosshairLabel.change && <small>
                    ({crosshairLabel.change})
                </small>}
            </div>}
            {hitDay && <div hidden ref={targetMarker} className="stock-trade-marker stock-target-marker"><span>{t('stockAnalysis.backtest.hpSellDate')}</span></div>}
            {buyDay && <div hidden ref={buyMarker} className="stock-trade-marker"><span>{t('stockAnalysis.trade.buyDay')}</span></div>}
            {sellDay && <div hidden ref={sellMarker} className="stock-trade-marker stock-sell-marker"><span>{t('stockAnalysis.trade.sellDay')}</span></div>}
            {profile && hoverPoint && <ProfileTooltip point={hoverPoint} profile={profile} formatPrice={formatCrosshair} close={bars[bars.length - 1]?.close} rise={rise} fall={fall}/>}
            {zone && hoverPoint && <ChartQuoteTooltip point={hoverPoint}>
                <LevelDetails zone={zone} rise={rise} fall={fall} close={bars[bars.length - 1].close} precision={precision}/>
            </ChartQuoteTooltip>}
            {!profile && !zone && quoteMode === 'tooltip' && hoverPoint && hoveredIndex >= 0 && (returnMode || (!drawingInProgress && !measurementInProgress)) && !settingsOpen && !memoDialog &&
                <ChartQuoteTooltip point={hoverPoint} className="stock-chart-quote-tooltip-with-comparisons">
                {!returnMode && <div className="stock-chart-quote-heading">
                    <strong>{name}</strong><time dateTime={quote.day}>{quote.day}</time>
                </div>}
                {!returnMode && <ChartQuoteDetails closeOnly={closeOnly} lines={averageLines} quoteIndex={quoteIndex} quote={quote} previous={previousQuote} market={market} colorMarket={colorMarket} showActivity={hasActivity} detailed/>}
                <div ref={setComparisonQuoteTarget}/>
            </ChartQuoteTooltip>}
            <div className="stock-memo-markers">
                {!returnMode && markers.map(({memo, x, y}) => <Tooltip key={memo.day} multiline hoverOnly content={
                    <div className="stock-memo-tooltip"><strong>{formatMemoDay.format(new Date(memo.day))}</strong><span>{memo.title}</span></div>
                }>
                    <button type="button" className="stock-memo-marker" style={{left: x, top: y}}
                            aria-label={`${formatMemoDay.format(new Date(memo.day))} · ${memo.title}`}
                            onClick={() => setMemoDialog({day: memo.day, editing: false})}><Pencil size={12} aria-hidden="true"/></button>
                </Tooltip>)}
            </div>
        </div>
        {memoDialog && <StockMemoDialog key={`${memoDialog.day}:${memoDialog.editing}`} name={name} day={memoDialog.day}
            memo={selectedMemo} editing={memoDialog.editing} onSave={saveMemo}
            onDelete={async () => {
                const day = memoDialog.day;
                await stockAnalysis.deleteMemo(symbol, day);
                setMemos(previous => previous.filter(memo => memo.day !== day));
                setMemoDialog(undefined);
            }}
            onClose={() => setMemoDialog(undefined)} onEdit={() => setMemoDialog({...memoDialog, editing: true})}/>}
        <IndicatorLegends rise={rise} fall={fall} breadthMarket={breadthIndex && t(`stockAnalysis.${breadthIndex.key}`)} interval={interval} benchmark={benchmark && t(`stockAnalysis.${benchmark.key}`)} chart={chartInstance} indicators={indicators} settings={indicatorSettings} bars={bars} hoveredDay={hoveredDay} hasActivity={hasActivity}/>
        {indicatorSettingsOpen && <IndicatorSettingsDialog settings={indicatorSettings} onClose={() => setIndicatorSettingsOpen(false)} onSave={settings => {
            savedRange.current = chart.current?.timeScale().getVisibleLogicalRange() ?? null;
            setIndicatorSettings(settings);
            setIndicatorSettingsOpen(false);
            try {localStorage.setItem(INDICATOR_SETTINGS_KEY, JSON.stringify(settings));} catch { /* Retain session settings. */ }
        }}/>}
        {preferences.failed && <button type="button" className="modal-action-cancel" onClick={preferences.retry}>
            {t('stockAnalysis.chartSyncFailed')}
        </button>}
        {settingsOpen && <ChartSettings averages={movingAverages} quoteMode={quoteMode} onSave={(values, mode) => {preferences.save(values, mode); setSettingsOpen(false);}} onClose={() => setSettingsOpen(false)}/>}
    </section>;
}
