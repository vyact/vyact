import CopyIconButton from '../common/CopyIconButton/CopyIconButton';
import {useTranslation} from 'react-i18next';
import {useEffect, useRef, useState} from 'react';
import {ChartNoAxesCombined, FileSpreadsheet, History, ListTree} from 'lucide-react';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import type {Position} from '../../services/manualTrade';
import {stockAnalysis, type DailyPrice} from '../../services/stockAnalysis';
import {aggregatePrices, type ChartInterval} from './chartData';
import {useTradeLabels} from './useTradeLabels';
import StockFinancials from './StockFinancials';
import StockDetailTabs, {type StockDetailTab} from './StockDetailTabs';
import StockNews from './StockNews';
import StockHistory from './StockHistory';
import StockLoadingIndicator from './StockLoadingIndicator';
import StockPriceChart from './StockPriceChart';
import './TradePriceViews.css';

type View = 'monthlyTrend' | 'buyChart' | Exclude<StockDetailTab, 'chart'>;
type Props = {row: Pick<Position, 'stocksNo' | 'stocksName' | 'stocksNameEn' | 'stocksType'>; buyDay?: string; sellDay?: string};

function frequency(changes: (number | undefined)[]) {
    const valid = changes.filter(value => value !== undefined);
    if (!valid.length) return null;
    const up = valid.filter(value => value > 0).length;
    const rate = up / valid.length * 100;
    return {up, total: valid.length, percent: Number(rate.toFixed(2))};
}

function Frequency({value}: {value: ReturnType<typeof frequency>}) {
    if (!value) return null;
    const {up, total, percent} = value;
    return <small data-majority={Math.sign(2 * up - total)}>{percent}% ({up}/{total})</small>;
}

function monthlyTrend(rows: DailyPrice[]) {
    const bars = aggregatePrices(rows, 'month');
    const years = [...new Set(bars.map(bar => bar.day.slice(0, 4)))].reverse();
    const byMonth = new Map(bars.map(({day, close}, index) => {
        const previous = bars[index - 1]?.close;
        return [day.slice(0, 7), {close, change: previous > 0 ? (close / previous - 1) * 100 : undefined}];
    }));
    const months = Array.from({length: 12}, (_, i) => String(i + 1).padStart(2, '0'));
    const cell = (year: string, month: string) => byMonth.get(year + '-' + month);
    const yearly = Object.fromEntries(years.map(year => [year, frequency(months.map(month => cell(year, month)?.change))]));
    const monthly = Object.fromEntries(months.map(month => [month, frequency(years.map(year => cell(year, month)?.change))]));
    const prices = Array.from(byMonth, ([month, {close, change}]) => ({
        month, close, changePercent: change === undefined ? null : Number(change.toFixed(2)),
    }));
    return {years, months, cell, data: {prices, upFrequency: {yearly, monthly}}};
}

function MonthlyTrend({trend}: {trend: ReturnType<typeof monthlyTrend>}) {
    const {years, months, cell, data} = trend;
    const {t, format} = useTradeLabels();
    const {i18n} = useTranslation();
    const monthLabel = new Intl.DateTimeFormat(i18n.language, {month: 'short'});
    return <div className="trade-months"><table>
        <thead><tr><th>{t('stockAnalysis.interval.month')}</th>
            {years.map(year => <th key={year}>{year}<Frequency value={data.upFrequency.yearly[year]}/></th>)}
        </tr></thead>
        <tbody>{months.map(month => <tr key={month}>
            <th scope="row">{monthLabel.format(new Date(2000, Number(month) - 1, 1))}<Frequency value={data.upFrequency.monthly[month]}/></th>
            {years.map(year => {
                const item = cell(year, month);
                const change = item?.change;
                return <td key={year} data-sign={Math.sign(change ?? 0)}>{format(item?.close)}
                    {change !== undefined && ' (' + change.toFixed(2) + '%)'}</td>;
            })}
        </tr>)}</tbody>
    </table></div>;
}

function useTradeViewLabels() {
    const labels = useTradeLabels();
    const viewLabel = (view: View) => view === 'history' || view === 'financials' || view === 'news'
        ? labels.t(`stockAnalysis.${view}.tab`) : labels.tr(view);
    return {...labels, viewLabel};
}

export function TradePriceDialog({row, buyDay, sellDay, view: initial, close, tabbed}: Props & {
    tabbed?: boolean; view: View; close: () => void}) {
    const {tr, name, t, viewLabel} = useTradeViewLabels();
    const [view, setView] = useState(initial);
    const needsPrices = view !== 'financials' && view !== 'news';
    const [rows, setRows] = useState<DailyPrice[]>();
    const [failed, setFailed] = useState(false);
    const [interval, setInterval] = useState<ChartInterval>('day');
    const capture = useRef(null);
    const symbol = row.stocksNo;
    const title = name(row) + ' · ' + (view === 'buyChart' && !buyDay ? t('stockAnalysis.history.chart') : viewLabel(view));
    useEffect(() => {
        if (!needsPrices || rows) return;
        setFailed(false);
        const controller = new AbortController();
        const {signal} = controller;
        stockAnalysis.prices(symbol, signal).then(data => {
            if (!signal.aborted) setRows(data);
        }).catch(() => {if (!signal.aborted) setFailed(true);});
        return () => controller.abort();
    }, [symbol, needsPrices, rows]);
    const trend = view === 'monthlyTrend' && rows?.length ? monthlyTrend(rows) : null;
    return <ModalOverlay onClose={close} closeOnBackdrop captureEscape aria-label={title}>
        <div className="trade-prices stock-market-colors" data-market="KR">
            <header><strong className="stock-history-summary-title">{title}
                {trend && <CopyIconButton className="stock-summary-copy"
                    text={JSON.stringify({symbol, name: name(row), ...trend.data}, null, 2)}/>}
            </strong>{view === 'buyChart' && buyDay && <span>{tr('buyDay')} {buyDay}</span>}
                {view === 'buyChart' && sellDay && <span>{tr('sellDay')} {sellDay}</span>}
                <ModalCloseButton onClick={close}/></header>
            {tabbed && view !== 'monthlyTrend' && <StockDetailTabs active={view === 'buyChart' ? 'chart' : view}
                onChange={tab => setView(tab === 'chart' ? 'buyChart' : tab)}/>}
            {view === 'news' ? <StockNews symbol={symbol}/>
                : view === 'financials' ? <StockFinancials symbol={symbol} market="KR"/>
                : failed ? <p role="alert">{t('stockAnalysis.connection.failed')}</p>
                : !rows ? <StockLoadingIndicator title={title}/>
                : !rows.length ? <p>{t('stockAnalysis.noPrices')}</p>
                : view === 'history' ? <StockHistory rows={rows} market="KR"/>
                : trend ? <MonthlyTrend trend={trend}/>
                : <StockPriceChart symbol={symbol} name={name(row)} label={title} buyDay={buyDay} sellDay={sellDay}
                    rows={rows} history={rows} requestHistory={() => {}} interval={interval} onIntervalChange={setInterval}
                    market="KR" directoryMarket="KR" directory={[]} comparisonTarget={null}
                    exchange={row.stocksType === 'KOSPI' || row.stocksType === 'KOSDAQ' ? row.stocksType : undefined}
                    captureChart={capture} manualRefreshVersion={0} autoRefreshEnabled={false} refreshSeconds={0}/>}
        </div>
    </ModalOverlay>;
}

export default function TradePriceViews({showName, ...props}: Props & {showName?: boolean}) {
    const {viewLabel, name} = useTradeViewLabels();
    const [view, setView] = useState<View>();
    return <>
        <div className="trade-price-actions">
            {([['monthlyTrend', ListTree], ['buyChart', ChartNoAxesCombined], ['history', History], ['financials', FileSpreadsheet]] as const).map(([key, Icon]) =>
                <button type="button" className="settings-icon-button" key={key} aria-label={viewLabel(key)}
                    onClick={() => setView(key)}><Icon size={15}/></button>)}
        </div>
        {showName && <button type="button" className="trade-stock-name" aria-haspopup="dialog"
            onClick={() => setView('buyChart')}>{name(props.row)}</button>}
        {view && <TradePriceDialog tabbed {...props} view={view} close={() => setView(undefined)}/>}
    </>;
}
