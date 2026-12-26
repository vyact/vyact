import {useMemo, useState} from 'react';
import {benchmark, fetchBacktestReturns, calculateBacktest, type BacktestQuarter, type BacktestQuery} from '../../services/backtest';
import {financialChangeRate, formatFinancialAmount} from '../../utils/stockFinancials';
import {useTranslation} from 'react-i18next';
import {ChartNoAxesCombined} from 'lucide-react';
import {ReturnsChartDialog} from './QuarterlyReturns';
import BacktestSummary from './BacktestSummary';
import BacktestDeciles from './BacktestDeciles';
import StockExternalLinks from './StockExternalLinks';
import TradeMultiSelect from './TradeMultiSelect';
import StockExchangeBadge from './StockExchangeBadge';
import {useOpenStockDetail} from './StockDetailContext';
import {useTradeLabels} from './useTradeLabels';

type Quarter = ReturnType<typeof calculateBacktest>['quarters'][number];

function Rate({value}: {value?: number | null}) {
    return value == null ? <>–</> : <b data-direction={value > 0 ? 'up' : value < 0 ? 'down' : undefined}>{Number(value.toFixed(2))}%</b>;
}

function Metric({label, children}: {label: string; children: React.ReactNode}) {
    return <div className="bt-metric"><span>{label}</span><div>{children}</div></div>;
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
    return <article className="trade-card trade-stack bt-quarter">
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
        <div className="bt-quarter-body">
            <aside className="bt-screen">
                <Metric label={tr('marketCapFiltered')}>{format(row.step1ItemCnt)}</Metric>
                {Object.values(row.passedFilterMap ?? {}).map((n, i) =>
                    <Metric key={i} label={t('stockAnalysis.backtest.phase', {n: i + 1})}>{format(n)}</Metric>)}
                <Metric label={tr('finalSelected')}>{positions.length}</Metric>
                {agg && (['Kospi','Kosdaq'] as const).map(key => {
                    const buy = key === 'Kospi' ? agg.buyKospi : agg.buyKosdaq;
                    const sell = key === 'Kospi' ? agg.sellKospi : agg.sellKosdaq;
                    return buy && sell && <button type="button" key={key} className="bt-index bt-index-link" onClick={() => open({
                        symbol: key === 'Kospi' ? 'KS11' : 'KQ11', name: key.toUpperCase(), buyDay: row.originBuyDate, sellDay: row.originSellDate,
                    })}>
                        <Metric label={key.toUpperCase()}><Rate value={benchmark(row, query.tradeTimingPoint, buy, sell)}/></Metric>
                        <Metric label="PBR">{buy.pbr} → {sell.pbr}</Metric>
                    </button>;
                })}
            </aside>
            <div className="bt-list" aria-label={tr('itemListCol')} role="region" tabIndex={0}>
                <div className="bt-columns bt-head">{['item','buy','sell','return'].map(k => <b key={k}>{tr(k)}</b>)}</div>
                {positions.map((p, index) => {
                    const item = p.item;
                    const exchange = item.type === 'KOSPI' || item.type === 'KOSDAQ' ? item.type : undefined;
                    const financial = (key: string, value: number, previous: number) =>
                        <Metric label={t('stockAnalysis.financials.' + key)}>
                            {amount(value)} <Rate value={financialChangeRate(value, previous)}/>
                        </Metric>;
                    return <div className="bt-position" key={item.stocksId}>
                        <div className="bt-columns">
                            <div className="bt-name">
                                <button className="trend-stock" onClick={() => open({symbol: item.stocksNo, name: name(item), exchange,
                                    buyDay: row.originBuyDate, sellDay: row.originSellDate})}>
                                    <small>{index + 1}.</small> {name(item)}
                                </button>
                                <div className="bt-code"><StockExternalLinks market="KR" symbol={item.stocksNo}/></div>
                                <div>{exchange && <StockExchangeBadge exchange={exchange}/>} {item.stocksNo} · {tr('order')} {item.ranking}</div>
                                <div>{t('stockAnalysis.ranking.MCAP')} {amount(item.marketCap)}</div>
                            </div>
                            <div>
                                <Metric label={tr('buyTick')}>{format(p.buy)}</Metric>
                                <Metric label={tr('buyPrice')}>{format(p.cost)}</Metric>
                                <Metric label={tr('buyVol')}>{format(p.quantity)}</Metric>
                            </div>
                            <div>
                                <Metric label={tr('sellTick')}>{format(p.sell)}</Metric>
                                <Metric label={tr('sellPrice')}>{format(p.proceeds)}</Metric>
                                <Metric label={tr('tax')}>{format(p.fee)}</Metric>
                            </div>
                            <div className="bt-outcome">
                                <div>{p.hit && <span title={tr('maxProfitCnt')}>★ </span>}{profit(p.gain, p.cost)}</div>
                                <Metric label={tr('maxFrate')}><Rate value={p.high}/></Metric>
                                <Metric label={tr('minFrate')}><Rate value={p.low}/></Metric>
                            </div>
                        </div>
                        <button type="button" className="bt-finance" onClick={() => open({symbol: item.stocksNo, name: name(item), exchange}, 'financials')}>
                            <small>QoQ</small>
                            {financial('revenue', item.salesP, item.qoqSalesP)}
                            {financial('operatingIncome', item.opProfit, item.qoqOpProfit)}
                            {financial('netIncome', item.netIncome, item.qoqNetIncome)}
                        </button>
                    </div>;
                })}
            </div>
            <aside className="bt-balance">
                <Metric label={tr('principal')}>{format(principal)}</Metric>
                <Metric label={tr('investedAmount')}>{format(cost)}</Metric>
                <Metric label={tr('uninvestedAmount')}>{format(principal - cost)}</Metric>
                <Metric label={tr('profit')}>{profit(gain, cost)}</Metric>
                <Metric label={tr('tax')}>{format(fee)}</Metric>
                <Metric label={tr('finalBalance')}>{format(principal + gain)}</Metric>
                <Metric label={tr('totalAsset')}>{format(data.assets)}</Metric>
                <div className="bt-index">
                    <Metric label={tr('upCnt')}><b data-direction="up">{positions.filter(p => p.gain > 0).length}</b></Metric>
                    <Metric label={tr('downCnt')}><b data-direction="down">{positions.filter(p => p.gain < 0).length}</b></Metric>
                    <Metric label={tr('maxProfitCnt')}>{positions.filter(p => p.hit).length}</Metric>
                </div>
            </aside>
        </div>
        <BacktestDeciles row={row} useOpen={query.tradeTimingPoint === 'OP'}/>
    </article>;
}

export default function BacktestResults({rows, query, defaults}: {rows: BacktestQuarter[]; query: BacktestQuery; defaults: boolean}) {
    const {t} = useTradeLabels();
    const tr = (key: string) => t('stockAnalysis.backtest.' + key);
    const [years, setYears] = useState<string[]>([]);
    const [periods, setPeriods] = useState<string[]>([]);
    const result = useMemo(() => calculateBacktest(rows.filter(r =>
        (!years.length || years.includes(String(r.year))) && (!periods.length || periods.includes(String(r.quarter)))), query),
    [years, periods, rows, query]);
    return <>
        <div className="trade-card trade-stack bt-summary">
            <div className="trade-line">
                <strong>{tr('cumulativeCol')}</strong>
                {tr(defaults ? 'useStrategyDefault' : 'run')} · {tr(query.sameInvestAmt ? 'simpleInterest' : 'compoundInterest')}
                <TradeMultiSelect label={tr('year')} ids={years} onChange={setYears}
                    options={[...new Set(rows.map(r => String(r.year)))].map(value => ({value, label: value}))}/>
                <TradeMultiSelect label={tr('quarterCol')} ids={periods} onChange={setPeriods}
                    options={['1','2','3','4'].map(value => ({value, label: value + 'Q'}))}/>
            </div>
            <BacktestSummary result={result} query={query} active={periods} select={setPeriods}/>
        </div>
        {result.quarters.map(data => <QuarterCard query={query} key={data.row.year + '-' + data.row.quarter} data={data}/>)}
    </>;
}
