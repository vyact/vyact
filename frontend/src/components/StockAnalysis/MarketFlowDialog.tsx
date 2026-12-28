import StockDateRange from './StockDateRange';
import StockLoadingIndicator from './StockLoadingIndicator';
import {lazy, Suspense, useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {stockRequest} from '../../services/vyvowStock';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import type {DailyDeciles} from './BacktestDeciles';
import {formatHistoryQuantity} from './historyNumberFormat';
import './Backtest.css';
import './StockMemoDialog.css';
import './MarketFlowDialog.css';

const BacktestDeciles = lazy(() => import('./BacktestDeciles'));
const codes = {foreign: 'FOR', individual: 'IND', institution: 'INS'} as const;
export type FlowView = {key: keyof typeof codes} & ({type: 'label'} | {type: 'amount'; anchor: DOMRect});
const groups = ['for', 'ind', 'ins', 'pen', 'itc', 'pef', 'fin'] as const;
type Trend = Record<`${typeof groups[number]}InvTtP` | 'kospiCp' | 'kosdaqCp' | 'kospiPbr' | 'kosdaqPbr', number | null> & {createdAt: string};
type Stock = {stocksId: number; name: string; netPrice: number; frate: number};
type Rankings = {buyTrends: Stock[]; sellTrends: Stock[]};
type Flows = {
    netTrendYearly: Trend[] | null; netTrendMonthly: Trend[] | null; netTrendDaily: Trend[] | null;
    investorBaseDate?: string | null;
    investorNetTrends: Partial<Record<typeof codes[keyof typeof codes], Rankings>>;
};
const direction = (v: number | null) => v == null || !v ? undefined : v > 0 ? 'up' : 'down';

function useFlowLabels() {
    const {t, i18n} = useTranslation('main');
    const locale = i18n.resolvedLanguage || i18n.language;
    const tr = (key: string) => t('stockAnalysis.koreaSummary.' + key);
    const money = (value: number) => formatHistoryQuantity(value, locale, key => t('stockAnalysis.history.numberUnits.' + key));
    const weekday = new Intl.DateTimeFormat(locale, {weekday: 'short', timeZone: 'UTC'});
    const day = (date: string) => date.replaceAll('-', '/') + ' (' + weekday.format(new Date(date)) + ')';
    return {t, tr, locale, money, day};
}

export function TrendTable({rows, period}: {rows?: Trend[] | null; period: 'daily' | 'monthly' | 'yearly'}) {
    const {t, tr, locale, money, day} = useFlowLabels();
    if (!rows || rows.length < 2) return <p>{tr(period)} · {t('stockAnalysis.collection.empty')}</p>;
    // The last period supplies the previous close only.
    const visible = rows.slice(0, -1);
    const amounts = (items: Trend[]) => groups.map(group => {
        const values = items.map(item => item[`${group}InvTtP`]).filter(v => v != null);
        const sum = values.length ? values.reduce((a,b) => a + b, 0) : null;
        return <td key={group} data-direction={direction(sum)}>{sum == null ? '–' : money(Math.round(sum * 1e8))}</td>;
    });
    return <table><caption>{tr(period)} · {tr('title')}</caption>
        <thead><tr><th>{tr(period)}</th>{groups.map(g => <th key={g}>{g === 'ins' ? tr('institution') : t('stockAnalysis.history.groups.' + g)}</th>)}
            <th>KOSPI</th><th>KOSDAQ</th></tr></thead>
        <tbody>{visible.map((row,i) => <tr key={row.createdAt}>
            <th>{period === 'daily' ? day(row.createdAt) : row.createdAt.slice(0, period === 'monthly' ? 7 : 4).replace('-', '/')}</th>
            {amounts([row])}
            {(['kospi','kosdaq'] as const).map(index => {
                const cp = row[`${index}Cp`], prev = rows[i+1][`${index}Cp`];
                const rate = cp != null && prev ? (cp / prev - 1) * 100 : null;
                return <td key={index}><span data-direction={direction(rate)}>{cp?.toLocaleString(locale) ?? '–'}
                    {rate != null && ' (' + Number(rate.toFixed(2)) + '%)'}</span>
                    <small>PBR {row[`${index}Pbr`] ?? '–'}</small></td>;
            })}
        </tr>)}</tbody>
        <tfoot><tr><th>{tr('total')} · {visible.length}</th>{amounts(visible)}<td colSpan={2}/></tr></tfoot>
    </table>;
}

export function TopStocks({data}: {data?: Rankings}) {
    const {tr, t, money} = useFlowLabels();
    if (!data?.buyTrends?.length && !data?.sellTrends?.length) return <p>{t('stockAnalysis.collection.empty')}</p>;
    return <>{(['buyTrends','sellTrends'] as const).map(side => {
        const stocks = data[side] ?? [];
        const color = side === 'buyTrends' ? 'up' : 'down';
        return <table key={side}><caption data-direction={color}>{tr(color === 'up' ? 'buys' : 'sells')}</caption>
            <tbody>{stocks.map(stock => <tr key={stock.stocksId}>
                <th>{stock.name}</th><td data-direction={color}>{money(stock.netPrice)}</td>
                <td data-direction={direction(stock.frate)}>{stock.frate?.toFixed(2)}%</td>
            </tr>)}</tbody>
            <tfoot><tr data-direction={color}><th>{tr('total')}</th><td>{money(stocks.reduce((a,s) => a + s.netPrice, 0))}</td><td/></tr></tfoot>
        </table>;
    })}</>;
}

export default function MarketFlowDialog({view, close}: {view: FlowView; close: () => void}) {
    const {t, tr, day} = useFlowLabels();
    const compact = view.type === 'amount';
    const deciles = !compact && view.key === 'institution';
    const title = compact ? tr(view.key) : deciles ? t('stockAnalysis.backtest.deciles') : tr('title');
    const [data, setData] = useState<Flows | DailyDeciles[]>();
    const [error, setError] = useState<string>();
    const [attempt, retry] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        const {signal} = controller;
        setError(undefined);
        stockRequest<Flows | DailyDeciles[]>(deciles ? 'stock/market-deciles' : 'stock/market-flows', 'GET', signal)
            .then(result => {if (!signal.aborted) setData(result);})
            .catch(e => {if (!signal.aborted) setError(e.message === '401' ? 'auth' : 'failed');});
        return () => controller.abort();
    }, [deciles, attempt]);
    const position = compact && view.anchor.bottom + 490 < window.innerHeight ? {
        position: 'absolute' as const, top: view.anchor.bottom + 8,
        left: Math.max(12, Math.min(window.innerWidth - 392, view.anchor.left + view.anchor.width / 2 - 190)),
        maxHeight: 'calc(100dvh - ' + (view.anchor.bottom + 20) + 'px)',
    } : undefined;
    const baseDate = compact && !Array.isArray(data) && data?.investorBaseDate;
    const loading = <StockLoadingIndicator title={title} iconOnly/>;
    return <ModalOverlay onClose={close} captureEscape closeOnBackdrop aria-label={title} dimOpacity={compact ? 0.15 : 0.6}>
        <div className="stock-memo-dialog stock-market-colors market-flow" data-market="KR" data-compact={compact} style={position}>
            <header className="stock-memo-heading">
                <h2>{title}{baseDate && <StockDateRange start={baseDate} end={baseDate} showCalendar={false}/>}</h2>
                <ModalCloseButton onClick={close}/>
            </header>
            <div className="market-flow-body">
                {error ? <p role="alert">{t('stockAnalysis.connection.' + error)} <button onClick={() => retry(attempt+1)}>{t('stockAnalysis.retry')}</button></p>
                    : !data ? loading
                    : Array.isArray(data) ? data.length ? <Suspense fallback={loading}>{data.map(row => <section key={row.baseDate}>
                        <strong>{day(row.baseDate)} · KOSPI <span data-direction={direction(row.kospiChangeRate)}>{row.kospiChangeRate.toFixed(2)}%</span>
                            {' · '}KOSDAQ <span data-direction={direction(row.kosdaqChangeRate)}>{row.kosdaqChangeRate.toFixed(2)}%</span></strong>
                        <BacktestDeciles row={row} timing="CP" onOpenStock={close}/>
                    </section>)}</Suspense> : <p>{t('stockAnalysis.collection.empty')}</p>
                    : compact ? <TopStocks data={data.investorNetTrends?.[codes[view.key]]}/>
                    : view.key === 'individual' ? <TrendTable rows={data.netTrendDaily} period="daily"/>
                    : !data.netTrendYearly && !data.netTrendMonthly ? <p>{t('stockAnalysis.collection.empty')}</p>
                    : <><TrendTable rows={data.netTrendYearly} period="yearly"/><TrendTable rows={data.netTrendMonthly} period="monthly"/></>}
            </div>
        </div>
    </ModalOverlay>;
}
