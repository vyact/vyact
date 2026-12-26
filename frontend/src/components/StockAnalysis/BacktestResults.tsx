import {useMemo, useState} from 'react';
import {benchmark, fetchBacktestReturns, calculateBacktest, type BacktestQuarter, type BacktestQuery} from '../../services/backtest';
import {financialChangeRate, formatFinancialAmount} from '../../utils/stockFinancials';
import {useTranslation} from 'react-i18next';
import {ChartNoAxesCombined} from 'lucide-react';
import {ReturnsChartDialog} from './QuarterlyReturns';
import TradeMultiSelect from './TradeMultiSelect';
import StockExchangeBadge from './StockExchangeBadge';
import {useOpenStockDetail} from './StockDetailContext';
import {useTradeLabels} from './useTradeLabels';

type Quarter = ReturnType<typeof calculateBacktest>['quarters'][number];

function Rate({value}: {value?: number | null}) {
    return value == null ? <>–</> : <b data-direction={value > 0 ? 'up' : value < 0 ? 'down' : undefined}>{Number(value.toFixed(2))}%</b>;
}

function QuarterCard({data, query}: {data: Quarter; query: BacktestQuery}) {
    const [chart, showChart] = useState(false);
    const load = useMemo(() => (signal: AbortSignal) => fetchBacktestReturns(data, query, signal), [data, query]);
    const {t, format, name, profit} = useTradeLabels();
    const tr = (key: string) => t('stockAnalysis.backtest.' + key);
    const open = useOpenStockDetail();
    const {i18n} = useTranslation('main');
    const amount = (n: number) => n == null ? '–' : formatFinancialAmount(n, '', i18n.language, t('stockAnalysis.financials.hundredMillion'));
    const {positions, row, cost, fee, gain, principal} = data;
    const {agg} = row;
    return <article className="trade-card trade-stack">
        <div className="trade-line">
            <strong>{row.year} · {row.quarter}Q</strong>
            <button type="button" className="trade-counts quarterly-trigger" aria-label={t('stockAnalysis.trade.dailyReturns')}
                disabled={!positions.length} onClick={() => showChart(true)}>
                <ChartNoAxesCombined size={15}/>{profit(gain, cost)}
            </button>
            {chart && <ReturnsChartDialog load={load} cap={query.maxProfitRate} close={() => showChart(false)}/>}
            <span>{tr('reportDeadline')} {row.reportDeadline}</span>
            <span>{tr('buyDate')} {row.originBuyDate} → {tr('sellDate')} {row.originSellDate} {row.closedQuarter === 'N' && tr('scheduled')}</span>
        </div>
        <div className="trade-line trade-counts">
            <span>{tr('marketCapFiltered')} {format(row.step1ItemCnt)}</span>
            {Object.entries(row.passedFilterMap ?? {}).map(([key, n]) => <span key={key}>{key} {format(n)}</span>)}
            <span>{tr('finalSelected')} {positions.length}</span>
            {agg && (['Kospi','Kosdaq'] as const).map(key => {
                const buy = agg[('buy' + key) as 'buyKospi' | 'buyKosdaq'];
                const sell = agg[('sell' + key) as 'sellKospi' | 'sellKosdaq'];
                return buy && sell && <span key={key}>{key.toUpperCase()} <Rate value={benchmark(row, query.tradeTimingPoint, buy, sell)}/> · PBR {buy.pbr} → {sell.pbr}</span>;
            })}
        </div>
        <div className="stock-history-table-scroll">
            <table className="stock-history-table">
                <thead><tr>
                    {['item','profitPrice','buyTick','sellTick','buyVol','buyPrice','sellPrice','maxFrate','minFrate','tax','order'].map(k => <th key={k}>{tr(k)}</th>)}
                    <th>{t('stockAnalysis.ranking.MCAP')}</th>
                    {['revenue','operatingIncome','netIncome'].map(k => <th key={k}>{t('stockAnalysis.financials.' + k)} (QoQ)</th>)}
                </tr></thead>
                <tbody>{positions.map(p => {
                    const item = p.item;
                    const exchange = item.type === 'KOSPI' || item.type === 'KOSDAQ' ? item.type : undefined;
                    return <tr key={item.stocksId}>
                        <th><button className="trend-stock" onClick={() => open({symbol: item.stocksNo, name: name(item), exchange,
                            buyDay: row.originBuyDate, sellDay: row.originSellDate})}>{name(item)}</button>
                            <div>{exchange && <StockExchangeBadge exchange={exchange}/>} {item.stocksNo}</div></th>
                        <td>{profit(p.gain, p.cost)}{p.hit && ' ★'}</td>
                        <td>{format(p.buy)}</td><td>{format(p.sell)}</td><td>{format(p.quantity)}</td>
                        <td>{format(p.cost)}</td><td>{format(p.proceeds)}</td>
                        <td><Rate value={p.high}/></td><td><Rate value={p.low}/></td>
                        <td>{format(p.fee)}</td><td>{item.ranking}</td><td>{amount(item.marketCap)}</td>
                        <td>{amount(item.salesP)} <Rate value={financialChangeRate(item.salesP, item.qoqSalesP)}/></td>
                        <td>{amount(item.opProfit)} <Rate value={financialChangeRate(item.opProfit, item.qoqOpProfit)}/></td>
                        <td>{amount(item.netIncome)} <Rate value={financialChangeRate(item.netIncome, item.qoqNetIncome)}/></td>
                    </tr>;
                })}</tbody>
            </table>
        </div>
        <div className="trade-line">
            <span>{tr('principal')} {format(principal)}</span>
            <span>{tr('investedAmount')} {format(cost)}</span>
            <span>{tr('uninvestedAmount')} {format(principal - cost)}</span>
            <span>{tr('tax')} {format(fee)}</span>
            <b>{tr('finalBalance')} {format(principal + gain)}</b>
            <b>{tr('totalAsset')} {format(data.assets)}</b>
        </div>
        {!!row.decileRangeResults?.length && <div className="bt-deciles">
            {row.decileRangeResults.map(d => <div key={d.decileRank}>
                <strong>D{d.decileRank} ({d.selectedCount})</strong>
                <span><Rate value={d.changeRate}/> / <Rate value={d.equalWeightRate}/></span>
                <small>▲ {d.riseCount} · − {d.flatCount} · ▼ {d.fallCount}</small>
            </div>)}
        </div>}
    </article>;
}

export default function BacktestResults({rows, query, defaults}: {rows: BacktestQuarter[]; query: BacktestQuery; defaults: boolean}) {
    const {t, format, profit} = useTradeLabels();
    const tr = (key: string) => t('stockAnalysis.backtest.' + key);
    const [years, setYears] = useState<string[]>([]);
    const [periods, setPeriods] = useState<string[]>([]);
    const {quarters, assets, average, fees} = useMemo(() => calculateBacktest(rows.filter(r =>
        (!years.length || years.includes(String(r.year))) && (!periods.length || periods.includes(String(r.quarter)))), query),
    [years, periods, rows, query]);
    const stocks = quarters.flatMap(q => q.positions);
    const counts = (values: number[]) => <><b data-direction="up">▲ {values.filter(v => v > 0).length}</b>
        <b data-direction="down">▼ {values.filter(v => v < 0).length}</b></>;
    return <>
        <div className="trade-card trade-stack">
            <div className="trade-line">
                <strong>{tr('cumulativeCol')}</strong>
                {tr(defaults ? 'useStrategyDefault' : 'run')} · {tr(query.sameInvestAmt ? 'simpleInterest' : 'compoundInterest')}
                <TradeMultiSelect label={tr('year')} ids={years} onChange={setYears}
                    options={[...new Set(rows.map(r => String(r.year)))].map(value => ({value, label: value}))}/>
                <TradeMultiSelect label={tr('quarterCol')} ids={periods} onChange={setPeriods}
                    options={['1','2','3','4'].map(value => ({value, label: value + 'Q'}))}/>
            </div>
            <div className="trade-line">
                <strong>{tr('totalAsset')} {format(assets)}</strong>
                {profit(assets - query.investAmt, query.investAmt)}
                <span>{tr('avgQuarterProfit')} <Rate value={average == null ? null : Number(average.toFixed(3))}/></span>
                <span>{tr('tax')} {format(fees)}</span>
            </div>
            <div className="trade-line">
                {tr('totalQuarter')} {quarters.length} {counts(quarters.map(q => q.gain))}
                {tr('item')} {stocks.length} {counts(stocks.map(p => p.gain))}
                ★ {tr('maxProfitCnt')} {stocks.filter(p => p.hit).length}
            </div>
        </div>
        {quarters.map(data => <QuarterCard query={query} key={data.row.year + '-' + data.row.quarter} data={data}/>)}
    </>;
}
