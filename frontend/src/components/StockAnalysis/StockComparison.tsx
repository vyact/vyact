import type {ChartSnapshotContext} from './chartSnapshot';
import {Tooltip} from '../common/Tooltip/Tooltip';
import StockMarketSelect from './StockMarketSelect';
import StockLoadingIndicator from './StockLoadingIndicator';
import StockSearchResults from './StockSearchResults';
import useStockDirectory from './useStockDirectory';
import {GLOBAL_INDICATOR_KEYS, isGlobalIndicator} from '../../utils/stockSymbols';
import {BANK_CREDIT_CODES, GLOBAL_CARDS, isBankCreditCard} from './globalIndicatorLayout';
import {withMarketIndices} from './stockDirectory';
import {useEffect, useRef, useState, type ReactNode, type RefObject} from 'react';
import {LineSeries, type IChartApi} from 'lightweight-charts';
import {createPortal} from 'react-dom';
import {ArrowLeft, ArrowRight, CircleHelp, Plus, RotateCcw, X} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {stockAnalysis, type BankCreditHistory, type BankCreditSeries, type DailyPrice, type StockSymbol, type StockMarket} from '../../services/stockAnalysis';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import {comparisonPeriodChange, comparisonPoints, comparisonReturns} from './comparisonData';
import type {ComparisonInterval} from './chartData';
import {chartDay} from './chartRuler';
import './StockComparison.css';
import {chartPriceFormat} from './chartPriceFormat';
import useStockPriceRefresh from './useStockPriceRefresh';

const comparisonColor = () => getComputedStyle(document.documentElement).getPropertyValue('--stock-comparison-color').trim();

type Candidate = StockSymbol & {bankCredit?: BankCreditSeries};
type Comparison = Candidate & {rows: DailyPrice[]; shift: number};
const isSurvey = (item: Candidate) => item.bankCredit !== undefined && item.bankCredit !== 'balance';

export default function StockComparison({chart, bars, interval, revision, directory, hoveredDay, children, actionTarget, quoteTarget, market, directoryMarket = market, colorMarket = market, onLayoutChange, quoteMode, refreshSeconds, autoRefreshEnabled = false, manualRefreshVersion = 0, snapshotComparisons, returnMode = false, onReturnModeChange, mainName, mainSymbol, bankCreditHistory}: {
    mainName: string;
    mainSymbol: string;
    bankCreditHistory?: BankCreditHistory;
    returnMode?: boolean;
    onReturnModeChange?: (enabled: boolean) => void;
    snapshotComparisons: RefObject<ChartSnapshotContext['comparisons']>;
    manualRefreshVersion?: number;
    refreshSeconds?: number;
    autoRefreshEnabled?: boolean;
    onLayoutChange: () => void;
    quoteMode: 'header' | 'tooltip';
    market: StockMarket;
    colorMarket?: StockMarket;
    actionTarget: HTMLDivElement | null;
    quoteTarget: HTMLDivElement | null;
    children: ReactNode;
    chart: RefObject<IChartApi | null>;
    bars: DailyPrice[];
    interval: ComparisonInterval;
    revision: unknown;
    directory: StockSymbol[];
    directoryMarket?: StockMarket;
    hoveredDay?: string;
}) {
    const {t, i18n} = useTranslation(['main', 'common']);
    const tr = (key: string) => t(`stockAnalysis.${key}`);
    const [items, setItems] = useState<Comparison[]>([]);
    useEffect(() => {snapshotComparisons.current = items.map(({symbol, name, shift}) => ({symbol, name, shift}));}, [items, snapshotComparisons]);
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [searchMarket, setSearchMarket] = useState<StockMarket | 'global'>(market);
    const language = i18n.resolvedLanguage ?? i18n.language;
    const selectedMarket = searchMarket === 'global' ? undefined : searchMarket;
    const {rows: searchDirectory, error: directoryError, reload: retryDirectory} = useStockDirectory(
        selectedMarket ?? market, language, open && selectedMarket !== undefined, directoryMarket, directory,
    );
    const directoryPending = selectedMarket !== undefined && !searchDirectory && !directoryError;
    const creditHistory = useRef<BankCreditHistory | undefined>(undefined);
    const displayReturns = returnMode && !items.some(isSurvey);
    const [draftShifts, setDraftShifts] = useState<Record<string, string>>({});
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(false);
    const request = useRef<AbortController | null>(null);
    useEffect(() => () => {request.current?.abort();}, []);
    useEffect(() => {
        const instance = chart.current;
        if (!instance || (!items.length && !instance.options().leftPriceScale.visible)) return;
        const range = instance.timeScale().getVisibleRange();
        let latestDay = bars[bars.length - 1]?.day;
        const returnBase = displayReturns && items.length ? instance.addSeries(LineSeries, {
            priceScaleId: 'left', color: getComputedStyle(document.documentElement).getPropertyValue('--info').trim(),
            lineWidth: 2, priceFormat: {type: 'custom', minMove: .01, formatter: (value: number) => `${value.toFixed(2)}%`},
            lastValueVisible: false, priceLineVisible: false,
        }) : null;
        const series = items.map(item => {
            const line = instance.addSeries(LineSeries, {
                priceScaleId: 'left', color: comparisonColor(), lineWidth: 2,
                priceFormat: displayReturns ? {type: 'custom', minMove: .01, formatter: (value: number) => `${value.toFixed(2)}%`} : chartPriceFormat(language),
                priceLineVisible: false, lastValueVisible: false,
            });
            const points = comparisonPoints(bars, item.rows, interval, item.shift, !!item.bankCredit);
            const lastDay = points[points.length - 1]?.time;
            if (lastDay && (!latestDay || lastDay > latestDay)) latestDay = lastDay;
            if (!displayReturns) line.setData(points);
            return line;
        });
        let updatingReturns = false;
        const updateReturns = () => {
            if (!returnBase || updatingReturns || !items[0]) return;
            updatingReturns = true;
            try {
                const visible = instance.timeScale().getVisibleRange();
                const data = comparisonReturns(bars, comparisonPoints(bars, items[0].rows, interval, items[0].shift, !!items[0].bankCredit), visible ? chartDay(visible.from) : undefined);
                returnBase.setData(data.base);
                series[0].setData(data.comparison);
            } finally {updatingReturns = false;}
        };
        updateReturns();
        if (returnBase) instance.timeScale().subscribeVisibleTimeRangeChange(updateReturns);
        const themeObserver = new MutationObserver(() => {
            const color = comparisonColor();
            series.forEach(line => line.applyOptions({color}));
            returnBase?.applyOptions({color: getComputedStyle(document.documentElement).getPropertyValue('--info').trim()});
        });
        themeObserver.observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
        // Axis visibility is a chart-wide layout option. Updating only pane 0's
        // scale leaves volume/indicator axis widgets missing during resize.
        instance.applyOptions({leftPriceScale: {visible: items.length > 0, borderVisible: false}});
        const restoreRange = () => {
            if (chart.current !== instance) return;
            if (range) instance.timeScale().setVisibleRange({
                from: range.from,
                to: latestDay && String(range.to) >= bars[bars.length - 1]?.day && latestDay > String(range.to) ? latestDay : range.to,
            });
        };
        restoreRange();
        // Showing the left axis changes the plot width on the next layout pass.
        // Restore dates after that resize as well so the latest candles stay visible.
        const restoreFrame = requestAnimationFrame(restoreRange);
        return () => {
            cancelAnimationFrame(restoreFrame);
            themeObserver.disconnect();
            if (returnBase) instance.timeScale().unsubscribeVisibleTimeRangeChange(updateReturns);
            // The parent disposes and replaces this chart when its interval changes.
            // Only remove series while their owning chart is still alive.
            // eslint-disable-next-line react-hooks/exhaustive-deps
            if (chart.current === instance) {series.forEach(line => instance.removeSeries(line)); if (returnBase) instance.removeSeries(returnBase);}
        };
    }, [chart, bars, interval, revision, items, language, displayReturns]);

    const add = async (symbol: Candidate) => {
        if (loading || items.some(item => item.symbol === symbol.symbol)) return;
        const controller = new AbortController();
        request.current = controller;
        setLoading(true);
        setError(false);
        try {
            let rows: DailyPrice[];
            if (symbol.bankCredit) {
                const history = bankCreditHistory?.data ? bankCreditHistory : creditHistory.current?.data
                    ? creditHistory.current : await stockAnalysis.bankCreditHistory(controller.signal);
                creditHistory.current = history;
                rows = (history.data?.[symbol.bankCredit] ?? []).map(({date, value}) => ({
                    day: date, open: value, high: value, low: value, close: value, volume: null,
                }));
            } else {
                rows = await stockAnalysis.prices(symbol.symbol, controller.signal);
            }
            if (controller.signal.aborted) return;
            if (!rows.length) {setError(true); return;}
            if (isSurvey(symbol)) onReturnModeChange?.(false);
            setItems([{...symbol, rows, shift: 0}]);
            onLayoutChange();
            setDraftShifts({});
            setOpen(false);
            setQuery('');
        } catch {
            if (!controller.signal.aborted) setError(true);
        } finally {
            if (!controller.signal.aborted) setLoading(false);
        }
    };
    const changeShift = (symbol: string, shift: number) => {
        if (Number.isInteger(shift) && Math.abs(shift) < bars.length) {
            onLayoutChange();
            setItems(previous => previous.map(item => item.symbol === symbol ? {...item, shift} : item));
        }
    };
    const candidates: Candidate[] = selectedMarket ? withMarketIndices(selectedMarket, searchDirectory ?? [], tr)
        : GLOBAL_CARDS.map(id => isBankCreditCard(id)
            ? {symbol: BANK_CREDIT_CODES[id], name: tr(`globalIndicators.bankCredit.${id === 'balance' ? 'title' : id}`), bankCredit: id}
            : {symbol: id, name: tr(`globalIndicators.${GLOBAL_INDICATOR_KEYS[id]}`)});
    const matches = candidates.filter(item => item.symbol !== mainSymbol && !items.some(selected => selected.symbol === item.symbol)
        && `${item.symbol} ${item.name}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 50);
    const number = new Intl.NumberFormat(i18n.resolvedLanguage, {maximumFractionDigits: 2});
    const percent = new Intl.NumberFormat(i18n.resolvedLanguage, {minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero'});
    const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, {dateStyle: 'medium', timeZone: 'UTC'});

    const renderComparisonQuote = (item: Comparison, inline = false) => {
                const day = hoveredDay ?? bars[bars.length - 1]?.day;
                if (displayReturns) {
                    const visible = chart.current?.timeScale().getVisibleRange();
                    const data = comparisonReturns(bars, comparisonPoints(bars, item.rows, interval, item.shift, !!item.bankCredit), visible ? chartDay(visible.from) : undefined);
                    const entries = [
                        {name: mainName, color: 'stock-comparison-main-color', point: data.base.find(point => point.time === day)},
                        {name: item.name, color: 'stock-comparison-name', point: data.comparison.find(point => point.time === day)},
                    ];
                    return <div className={`stock-comparison-returns${inline ? ' stock-comparison-returns-inline' : ''}`} key={item.symbol}>
                        {day && <time dateTime={day}>{date.format(new Date(day))}</time>}
                        {entries.map(entry => <div className={entry.color} key={entry.color}><strong>{entry.name}</strong>
                            <span>{entry.point ? `${percent.format(entry.point.value)}%` : tr('compareNoPoint')}</span></div>)}
                    </div>;
                }
                const point = comparisonPoints(bars, item.rows, interval, item.shift, !!item.bankCredit).find(point => point.time === day);
                const change = point && !isSurvey(item) ? comparisonPeriodChange(item.rows, point.sourceDay, interval) : null;
                const value = point ? <span>{isSurvey(item) ? t('stockAnalysis.globalIndicators.bankCredit.netValue', {value: number.format(point.value)}) : number.format(point.value)}
                    {change !== null && <span className="stock-quote-change" data-direction={change > 0 ? 'up' : change < 0 ? 'down' : 'flat'}>({percent.format(change)}%)</span>}
                </span> : <span>{tr('compareNoPoint')}</span>;
                if (inline) return <div className="stock-comparison-quote stock-comparison-quote-inline" data-market={colorMarket} key={item.symbol}>
                    {point && <time dateTime={point.sourceDay}>{date.format(new Date(point.sourceDay))}</time>}
                    {value}
                </div>;
                return <div key={item.symbol}>
                    <div className="stock-chart-quote-heading">
                        <strong className="stock-comparison-name">{item.name}</strong>
                        {point && <time dateTime={point.sourceDay}>{point.sourceDay}</time>}
                    </div>
                    <dl className="stock-price-chart-quote stock-price-chart-quote-detailed" data-market={colorMarket}>
                        <div><dt>{tr(item.bankCredit || isGlobalIndicator(item.symbol) ? 'comparisonIndicatorValue' : 'close')}</dt>
                            <dd>{value}</dd></div>
                    </dl>
                </div>;
    };

    return <>
        {refreshSeconds !== undefined && items.filter(item => !item.bankCredit).map(item => <ComparisonRefresh key={item.symbol} symbol={item.symbol} seconds={refreshSeconds}
            enabled={autoRefreshEnabled} manualRefreshVersion={manualRefreshVersion} onRows={rows => setItems(current => current.map(value =>
                value.symbol === item.symbol ? {...value, rows} : value))}/>)}
        <div className="stock-price-chart-toolbar">
            {children}
        </div>
        {actionTarget && createPortal(<button type="button" className="modal-action-cancel" disabled={loading}
            onClick={() => {setError(false); setOpen(true);}}><Plus size={14} aria-hidden="true"/>{tr('compareAdd')}</button>, actionTarget)}
        {!!items.length && <div className="stock-comparison">
        {items.map(item => {
            const draft = draftShifts[item.symbol] ?? String(item.shift);
            const value = Number(draft);
            const valid = draft.trim() !== '' && Number.isInteger(value) && Math.abs(value) < bars.length;
            const setDraft = (value: string) => setDraftShifts(previous => ({...previous, [item.symbol]: value}));
            return <div className="stock-comparison-row" key={item.symbol}>
                <Tooltip multiline size="medium" hoverOnly content={<div className="rich-tooltip-content stock-comparison-help">
                    <section className="stock-comparison-help-section">
                    <strong className="rich-tooltip-title">{tr(displayReturns ? 'chartActions.returns' : 'chartActions.price')}</strong>
                    <p className="rich-tooltip-description">{tr(displayReturns ? 'chartActions.returnBasis' : 'compareHelpChart')}</p>
                    {displayReturns ? <div className="stock-comparison-return-legend">
                        <span className="stock-comparison-main-color">{tr('chartActions.mainSymbol')} · {mainName}</span>
                        <span className="stock-comparison-name">{tr('chartActions.comparisonSymbol')} · {item.name}</span>
                    </div> : <p>{tr('compareHelpUnit')}</p>}
                    </section>
                    <section className="stock-comparison-help-section">
                        <strong className="rich-tooltip-title">{tr('compareShift')}</strong>
                        <ul>{['compareHelpShift', 'compareHelpPositive'].map(key => <li key={key}>{tr(key)}</li>)}</ul>
                    </section>
                </div>}>
                    <button type="button" className="stock-comparison-help-button" aria-label={tr('compareHelpTitle')}><CircleHelp size={14} aria-hidden="true"/></button>
                </Tooltip>
                {onReturnModeChange && !isSurvey(item) && <div className="stock-comparison-mode" role="group" aria-label={tr('chartActions.comparisonMode')}>
                    {[false, true].map(enabled => <button type="button" className="modal-action-cancel" key={String(enabled)} aria-pressed={displayReturns === enabled}
                        onClick={() => onReturnModeChange(enabled)}>{tr(`chartActions.${enabled ? 'returns' : 'price'}`)}</button>)}
                </div>}

                <span className="stock-comparison-dot"/>
                <strong>{item.name}</strong>

                <span className="stock-comparison-shift">
                    <button type="button" aria-label={tr('compareEarlier')} disabled={valid && value <= 1 - bars.length}
                        onClick={() => setDraft(String((valid ? value : 0) - 1))}><ArrowLeft size={13}/></button>
                    <input type="text" inputMode="text" value={draft} aria-invalid={!valid}
                        aria-label={tr('compareShift')} onChange={event => {if (/^-?\d*$/.test(event.target.value)) setDraft(event.target.value);}}
                        onKeyDown={event => {if (event.key === 'Enter' && valid) {event.preventDefault(); changeShift(item.symbol, value); setDraft(String(value));}}}/>
                    <button type="button" aria-label={tr('compareLater')} disabled={valid && value >= bars.length - 1}
                        onClick={() => setDraft(String((valid ? value : 0) + 1))}><ArrowRight size={13}/></button>
                </span>
                <button type="button" className="stock-comparison-apply" disabled={!valid || value === item.shift} onClick={() => {changeShift(item.symbol, value); setDraft(String(value));}}>{tr('compareApply')}</button>
                <button type="button" className="stock-comparison-reset" aria-label={tr('compareReset')} onClick={() => {changeShift(item.symbol, 0); setDraft('0');}}><RotateCcw size={14} aria-hidden="true"/></button>
                {quoteMode === 'header' && renderComparisonQuote(item, true)}
                <button type="button" className="stock-comparison-remove" aria-label={t('common:remove')}
                    onClick={() => {onReturnModeChange?.(false); setItems(previous => previous.filter(entry => entry.symbol !== item.symbol)); setDraftShifts(previous => {const next = {...previous}; delete next[item.symbol]; return next;});}}><X size={14}/></button>
            </div>;
        })}
        </div>}
        {quoteMode === 'tooltip' && quoteTarget && createPortal(<div className="stock-comparison-quotes">
            {items.map(item => renderComparisonQuote(item))}
        </div>, quoteTarget)}
        {open && <ModalOverlay onClose={loading ? undefined : () => setOpen(false)} closeOnBackdrop captureEscape aria-labelledby="stock-comparison-title">
            <div className="stock-search-dialog stock-comparison-dialog" aria-busy={loading || directoryPending}>
                <header><h2 id="stock-comparison-title">{tr('compareAdd')}</h2><ModalCloseButton disabled={loading} onClick={() => setOpen(false)}/></header>
                <StockMarketSelect includeGlobal value={searchMarket} compact portal={false}
                    disabled={loading} onChange={value => {setSearchMarket(value); setQuery('');}}/>
                <StockSearchResults key={searchMarket} results={matches} query={query} onQueryChange={setQuery}
                    disabled={loading} showAdd onSelect={add} emptyMessage={directoryPending ? undefined : tr('radarNoResults')}/>
                {(loading || directoryPending) && <StockLoadingIndicator title={tr('compareAdd')} overlay iconOnly/>}
                <div className="stock-comparison-status">
                    {selectedMarket && directoryError && <div className="stock-comparison-directory-error"><p role="alert">{tr('directoryError')}</p><button type="button" className="modal-action-cancel" onClick={() => {retryDirectory();}}>{tr('retry')}</button></div>}
                    {error && <p role="alert">{tr('historyError')}</p>}
                </div>
            </div>
        </ModalOverlay>}
    </>;
}

function ComparisonRefresh({symbol, seconds, enabled, onRows, manualRefreshVersion}: {
    manualRefreshVersion: number;
    symbol: string; seconds: number; enabled: boolean; onRows: (rows: DailyPrice[]) => void;
}) {
    useStockPriceRefresh(symbol, seconds, enabled, onRows, manualRefreshVersion);
    return null;
}
