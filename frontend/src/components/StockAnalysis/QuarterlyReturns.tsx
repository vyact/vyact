import {useEffect, useMemo, useState} from 'react';
import {ChartNoAxesCombined} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {Brokerage, Strategy} from '../../services/manualTrade';
import {fetchQuarterlyReturns, RETURN_CAP} from '../../services/quarterlyReturns';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import StockLoadingIndicator from './StockLoadingIndicator';
import {useTradeLabels} from './useTradeLabels';
import './QuarterlyReturns.css';

type Props = {strategy: Strategy; account: Brokerage};
type Days = {date: string; rate: number | null; stocks: ({
    row: {id: number; stocksName: string; stocksNameEn?: string}; buy: number; price: number; locked: boolean; rate: number;
} | null)[]}[];

function DirectionCounts({up, down}: {up: number; down: number}) {
    return <><b data-direction="up">↑ {up}</b><b data-direction="down">↓ {down}</b></>;
}

export default function QuarterlyReturns({strategy, account, enabled, up, down}: Props & {enabled: boolean; up: number; down: number}) {
    const [snapshot, setSnapshot] = useState<Props>();
    const {tr} = useTradeLabels();
    const counts = <DirectionCounts up={up} down={down}/>;
    if (!enabled || !strategy.buyDate || !strategy.sellDate) return <div className="trade-counts">{counts}</div>;
    return <>
        <button type="button" className="trade-counts quarterly-trigger" aria-label={tr('dailyReturns')}
            aria-haspopup="dialog" onClick={() => setSnapshot({strategy, account})}>
            <ChartNoAxesCombined size={13}/>{counts}
        </button>
        {snapshot && <ReturnsDialog {...snapshot} close={() => setSnapshot(undefined)}/>}
    </>;
}

function ReturnsDialog({strategy, account, close}: Props & {close: () => void}) {
    const load = useMemo(() => (signal: AbortSignal) => fetchQuarterlyReturns(strategy, account, signal), [strategy, account]);
    return <ReturnsChartDialog load={load} cap={RETURN_CAP} close={close}/>;
}

export function ReturnsChartDialog({load, cap, slippage, close}: {
    load: (signal: AbortSignal) => Promise<Days>; cap: number; slippage?: number; close: () => void;
}) {
    const {t, tr} = useTradeLabels();
    const [days, setDays] = useState<Days>();
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        load(controller.signal)
            .then(data => {if (!controller.signal.aborted) setDays(data);})
            .catch(() => {if (!controller.signal.aborted) setFailed(true);});
        return () => controller.abort();
    }, [load]);
    const title = tr('dailyReturns');
    return <ModalOverlay onClose={close} closeOnBackdrop captureEscape aria-label={title}>
        <div className="trade-prices quarterly-returns stock-market-colors" data-market="KR">
            <header><strong>{title}</strong><ModalCloseButton onClick={close}/></header>
            {failed ? <p role="alert">{t('stockAnalysis.connection.failed')}</p>
                : !days ? <StockLoadingIndicator title={title}/>
                : days.some(day => day.rate !== null) ? <ReturnsChart days={days} cap={cap} slippage={slippage}/>
                : <p>{t('stockAnalysis.noPrices')}</p>}
        </div>
    </ModalOverlay>;
}

function plot(days: Days) {
    const rates = days.flatMap(day => [day.rate, ...day.stocks.map(stock => stock?.rate ?? null)])
        .filter(value => value !== null);
    const low = rates.reduce((a, b) => Math.min(a, b), 0);
    const high = rates.reduce((a, b) => Math.max(a, b), 0);
    const range = high - low || 1;
    const rough = range / 5;
    const unit = 10 ** Math.floor(Math.log10(rough));
    const step = Math.max(1, Math.round(rough / unit)) * unit;
    const bottom = Math.floor(low / step) * step;
    const top = Math.ceil((high + range * 0.06) / step) * step;
    const x = (i: number) => days.length === 1 ? 50 : i / (days.length - 1) * 100;
    const y = (rate: number) => (top - rate) / (top - bottom) * 100;
    function path(values: (number | null)[]) {
        return values.map((rate, i) => rate === null ? '' :
            `${values[i - 1] == null ? 'M' : 'L'}${x(i)},${y(rate)}`).join(' ');
    }
    return {x, y, ticks: Array.from({length: Math.round((top - bottom) / step) + 1}, (_, i) => bottom + i * step),
        portfolio: path(days.map(day => day.rate)),
        lines: days[0].stocks.map((_, i) => {
            const stocks = days.map(day => day.stocks[i]);
            const first = stocks.findIndex(stock => stock?.locked);
            const hit = stocks[first];
            return {
                path: path(stocks.map(stock => stock?.rate ?? null)),
                marker: hit && {left: x(first) + '%', top: y(hit.rate) + '%'},
            };
        })};
}

function ReturnsChart({days, cap, slippage}: {days: Days; cap: number; slippage?: number}) {
    const {tr, t, name, format} = useTradeLabels();
    const {i18n} = useTranslation();
    const [selected, setSelected] = useState<number>();
    const chart = useMemo(() => plot(days), [days]);
    const last = days.length - 1;
    const active = selected === undefined ? undefined : days[selected];
    const percent = new Intl.NumberFormat(i18n.language, {style: 'percent', signDisplay: 'exceptZero', minimumFractionDigits: 2});
    const date = (day: Days[number], short = false) => new Date(day.date + 'T00:00:00').toLocaleDateString(i18n.language,
        short ? {month: 'numeric', day: 'numeric'} : undefined);
    const rate = (value: number | null) => value === null ? '–' :
        <b data-direction={value > 0 ? 'up' : value < 0 ? 'down' : undefined}>{percent.format(value / 100)}</b>;
    const valid = days.filter(day => day.rate !== null);
    const peak = valid.reduce((a, b) => a.rate! >= b.rate! ? a : b);
    const trough = valid.reduce((a, b) => a.rate! <= b.rate! ? a : b);
    const session = (day: Days[number]) => t('stockAnalysis.trade.returnDay', {n: days.indexOf(day) + 1});
    const focus = active ?? days[last];
    const entries = active?.stocks.filter(stock => stock !== null).sort((a, b) => b.rate - a.rate) ?? [];
    const labels = Math.min(6, days.length);
    return <section className="returns-content" data-loss={(days[last].rate ?? 0) < 0}>
        <div className="returns-summary">
            <div>{tr('finalReturn')}{rate(days[last].rate)}</div>
            <div><span>{tr('peakReturn')}<small>{date(peak)} · {session(peak)}</small></span>{rate(peak.rate)}</div>
            <div><span>{tr('lowestReturn')}<small>{date(trough)} · {session(trough)}</small></span>{rate(trough.rate)}</div>
            <div>{tr('holdingDays')}<b>{format(days.length)}</b></div>
        </div>
        <div className="returns-legend"><strong>{tr('averageReturn')}</strong><strong>{tr('individualReturns')}</strong>
            <span><b className="returns-max">{tr('returnMax')}</b> {slippage === undefined
                ? t('stockAnalysis.trade.returnCap', {cap})
                : t('stockAnalysis.backtest.returnCap', {cap, slippage})}</span></div>
        <div className="returns-body">
            <div className="returns-plot" role="slider" tabIndex={0} aria-label={tr('dailyReturns')}
                aria-valuemin={1} aria-valuemax={days.length} aria-valuenow={(selected ?? last) + 1}
                aria-valuetext={date(focus)}
                onKeyDown={event => {
                    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                    event.preventDefault();
                    setSelected(Math.max(0, Math.min(last, (selected ?? last) + (event.key === 'ArrowLeft' ? -1 : 1))));
                }}
                onPointerMove={event => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    setSelected(Math.round(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) * last));
                }}>
                {chart.ticks.map(tick => <div key={tick} className="returns-grid" style={{top: chart.y(tick) + '%'}}>
                    <span>{format(+tick.toFixed(4))}%</span></div>)}
                {Array.from({length: labels}, (_, n) => {
                    const i = Math.round(n * last / Math.max(1, labels - 1));
                    return <div key={i} className="returns-date" style={{left: chart.x(i) + '%'}}><span>{date(days[i], true)}</span></div>;
                })}
                <svg viewBox="0 0 100 100" preserveAspectRatio="none">
                    {chart.lines.map((line, i) => <path key={i} d={line.path} className={line.marker ? "returns-capped" : undefined}/>)}
                    <path className="returns-total" d={chart.portfolio}/>
                </svg>
                {chart.lines.map((line, i) => line.marker && <i key={i} className="returns-capped" style={line.marker}/>)}
                {active && <div className="returns-cursor" style={{left: chart.x(selected!) + '%'}}/>}
                {focus.rate !== null && <i style={{left: chart.x(selected ?? last) + '%',
                    top: chart.y(focus.rate) + '%'}}/>}
            </div>
            <aside>{active ? <>
                <header>{date(active)} {rate(active.rate)}
                    <span className="returns-counts">
                        <span>{session(active)} / {t('quickCalculators.dayCount', {count: days.length})}</span>
                        <DirectionCounts up={entries.filter(stock => stock.rate > 0).length}
                            down={entries.filter(stock => stock.rate < 0).length}/>
                    </span>
                </header>
                {entries.map(stock =>
                    <div key={stock.row.id} data-locked={stock.locked}>
                        <span>{name(stock.row)}</span>
                        {stock.locked && <b className="returns-max">{tr('returnMax')}</b>}
                        {rate(stock.rate)}
                        <small>{format(stock.buy)} → {format(stock.price)}</small></div>)}
            </> : tr('hoverReturns')}</aside>
        </div>
    </section>;
}
