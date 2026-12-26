import {useMemo, useState} from 'react';
import {backtestPrices, openingChange, benchmark, fetchBacktestReturns, calculateBacktest, type BacktestQuarter, type BacktestQuery} from '../../services/backtest';
import {direction, Rate, useBacktestValues} from './BacktestValues';
import BacktestHelp from './BacktestHelp';
import {priceChange} from '../../services/manualTrade';
import {ChartNoAxesCombined} from 'lucide-react';
import {ReturnsChartDialog} from './QuarterlyReturns';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';
import BacktestSummary from './BacktestSummary';
import BacktestDeciles from './BacktestDeciles';
import StockExternalLinks from './StockExternalLinks';
import TradeMultiSelect from './TradeMultiSelect';
import StockExchangeBadge from './StockExchangeBadge';
import {useOpenStockDetail} from './StockDetailContext';
import {useTradeLabels} from './useTradeLabels';

type Quarter = ReturnType<typeof calculateBacktest>['quarters'][number];

function finalRate(position: Quarter['positions'][number]) {
    return position.cost ? Math.round(position.gain / position.cost * 100 * 100) / 100 : 0;
}

function Metric({label, children}: {label: React.ReactNode; children: React.ReactNode}) {
    return <div className="bt-metric"><span>{label}</span><div>{children}</div></div>;
}

const screenHelp = new Map([
    ['MIN_PRICE_FILTER', 'price'],
    ['SHORT_TERM_MOMENTUM', 'momentum'],
    ['UNDERVALUED_POSITION', 'position'],
    ['MIN_TURNOVER_THRESHOLD', 'turnover'],
]);

type RefreshProps = {pending: boolean; refresh: (scope: string) => void};

function CacheButton({row, pending, refresh}: RefreshProps & {row?: BacktestQuarter}) {
    const {tr} = useBacktestValues();
    const label = tr(row ? 'clearCache' : 'clearAllCache');
    const scope = row ? row.year + 'Q' + row.quarter : 'all';
    const {t} = useTradeLabels();
    const [confirming, setConfirming] = useState(false);
    const title = row ? scope + ' ' + label : label;
    return <>
        <button type="button" className="bt-cache" disabled={pending} aria-haspopup="dialog"
            aria-label={title} onClick={() => setConfirming(true)}>{label}</button>
        {confirming && <ConfirmModal title={title} description={tr('refreshConfirm')} actionLayout="horizontal"
            options={[{value: 'cancel', label: t('common:cancel')},
                {value: 'delete', label: t('common:delete'), variant: 'danger'}]}
            onClose={() => setConfirming(false)} onSelect={value => {
                setConfirming(false);
                if (value === 'delete' && !pending) refresh(scope);
            }}/>}
    </>;
}

function QuarterCard({data, query, ...cache}: RefreshProps & {data: Quarter; query: BacktestQuery}) {
    const [chart, showChart] = useState(false);
    const load = useMemo(() => (signal: AbortSignal) => fetchBacktestReturns(data, query, signal), [data, query]);
    const {t, format, name} = useTradeLabels();
    const {tr, amount, financial, date} = useBacktestValues();
    const open = useOpenStockDetail();
    const {positions, row, cost, fee, gain, principal} = data;
    const {agg} = row;
    const gap = openingChange(row.finalItems);
    const up = positions.filter(p => p.gain > 0).length;
    const high = positions.flatMap(p => p.high == null ? [] : [p.high]);
    const low = positions.flatMap(p => p.low == null ? [] : [p.low]);
    const final = positions.filter(p => p.cost).map(p => p.gain / p.cost * 100);
    const net = <b data-direction={direction(gain)}>{amount(gain)} ({cost ? (gain / cost * 100).toFixed(2) : 0}%)</b>;
    const deciles = new Map(row.decileRangeResults?.flatMap(d =>
        d.decileStocks?.map(s => [s.stocksId, d.decileRank] as const) ?? []));
    return <article className="trade-card trade-stack bt-quarter">
        {chart && <ReturnsChartDialog load={load} cap={query.maxProfitRate} slippage={query.slippage} close={() => showChart(false)}/>}
        <div className="bt-quarter-body">
            <aside className="bt-screen">
                <div className="bt-quarter-id"><strong title={row.year + ' · ' + row.quarter + 'Q'}>{row.quarter}Q{String(row.year).slice(-2)}</strong>
                    <CacheButton row={row} {...cache}/></div>
                <Metric label={<BacktestHelp label={tr('marketCapFiltered')} help={tr('screenHelp.cap')}/>}>
                    {format(row.step1ItemCnt)}
                </Metric>
                {Object.entries(row.passedFilterMap ?? {}).map(([filter, n], i) => {
                    const label = t('stockAnalysis.backtest.phase', {n: i + 1});
                    const key = screenHelp.get(filter) ?? filter;
                    const help = t('stockAnalysis.backtest.screenHelp.' + key, {defaultValue: ''});
                    return <Metric key={filter} label={help ? <BacktestHelp label={label} help={help}/> : label}>
                        {format(n)}
                    </Metric>;
                })}
                <Metric label={tr('finalSelected')}>{positions.length}</Metric>
                {row.topMarketCapItems?.slice(0,3).map(item => {
                    const price = row.closedQuarter === 'N' ? item.sellCp : item.sellOp;
                    return <button className="bt-leader" key={item.stocksId} onClick={() => open({symbol: item.stocksNo,
                        name: name(item), buyDay: row.originBuyDate, sellDay: row.originSellDate})}>
                        <b><ChartNoAxesCombined size={12}/> {name(item)}</b>
                        <span>{format(price)} <Rate value={priceChange(price, item.buyOp ?? 0)}/></span>
                    </button>;
                })}
            </aside>
            <aside className="bt-market">
                <Metric label={tr('reportDeadline')}>{date(row.reportDeadline)}</Metric>
                <Metric label={tr('buyDate')}>{date(row.originBuyDate)}</Metric>
                <Metric label={tr('sellDate')}>{date(row.originSellDate)} {row.closedQuarter === 'N' && tr('scheduled')}</Metric>
                <button type="button" className="bt-leader bt-total" aria-label={t('stockAnalysis.trade.dailyReturns')}
                    disabled={!positions.length} onClick={() => showChart(true)}>
                    <span><ChartNoAxesCombined size={12}/> {tr('allItems')}</span> {net}
                </button>
                {agg && (['Kospi','Kosdaq'] as const).map(key => {
                    const buy = key === 'Kospi' ? agg.buyKospi : agg.buyKosdaq;
                    const sell = key === 'Kospi' ? agg.sellKospi : agg.sellKosdaq;
                    return buy && sell && <button type="button" key={key} className="bt-index bt-index-link" onClick={() => open({
                        symbol: key === 'Kospi' ? 'KS11' : 'KQ11', name: key.toUpperCase(), buyDay: row.originBuyDate, sellDay: row.originSellDate,
                    })}>
                        <Metric label={<><ChartNoAxesCombined size={12}/> {t('stockAnalysis.index' + key)}</>}>
                            {format(row.closedQuarter === 'N' ? sell.cp : sell.op)} <Rate value={benchmark(row, query.tradeTimingPoint, buy, sell)}/></Metric>
                        <Metric label="PBR">{buy.pbr} → {sell.pbr}</Metric>
                    </button>;
                })}
                {agg && <div className="bt-index">
                    <Metric label={t('stockAnalysis.financials.revenue') + ' (QoQ)'}>{financial(agg.curSumSaleP,agg.prevSumSaleP)}</Metric>
                    <Metric label={t('stockAnalysis.financials.operatingIncome') + ' (QoQ)'}>{financial(agg.curSumOpProfit,agg.prevSumOpProfit)}</Metric>
                    <div className="bt-flow">{(['for','ind','ins','pen'] as const).map(key => {
                        const value = agg[`${key}InvTtP`];
                        return value != null && <b key={key} data-direction={direction(value)}>{t('stockAnalysis.history.groups.' + key)} {amount(value)}</b>;
                    })}</div>
                </div>}
            </aside>
            <div className="bt-list" aria-label={tr('itemListCol')} role="region" tabIndex={0}>
                <div className="bt-columns bt-head">{['item','buy','sell','return'].map(k => <b key={k}>{k === 'return' ? <BacktestHelp label={tr(k)} help={tr('returnHelp')}/> : tr(k)}</b>)}</div>
                {[...positions].sort((a, b) => finalRate(b) - finalRate(a)).map((p, index) => {
                    const item = p.item;
                    const exchange = item.type === 'KOSPI' || item.type === 'KOSDAQ' ? item.type : undefined;
                    const figure = (key: string, value: number, previous: number) =>
                        <Metric label={t('stockAnalysis.financials.' + key)}>
                            {financial(value, previous)}
                        </Metric>;
                    return <div className="bt-position" key={item.stocksId}>
                        <div className="bt-columns">
                            <div className="bt-name">
                                <div className="bt-identity">
                                    {p.adjustment && <BacktestHelp iconOnly label={tr('adjustmentRatio')} help={[
                                        p.adjustment.memo, tr('originBuyTick') + ' : ' + format(p.adjustment.entry),
                                        tr('adjustmentRatio') + ' : ' + p.adjustment.adjustmentRatio,
                                    ].filter(Boolean).join('{br}')}/>}
                                    <button className="trend-stock" onClick={() => open({symbol: item.stocksNo, name: name(item), exchange,
                                    chartWindow: row.beforeReportDeadline && row.afterSellDate
                                        ? {start: row.beforeReportDeadline, end: row.afterSellDate} : undefined,
                                    snapshot: backtestPrices(row, item.stocksId),
                                    targetPrice: p.hit ? p.sell : undefined,
                                    targetDay: p.hit && row.timeseriesMap ? Object.keys(row.timeseriesMap).sort().find(day =>
                                        day >= row.originBuyDate && day <= row.originSellDate &&
                                        row.timeseriesMap?.[day].some(q => q.stocksId === item.stocksId && q.adjHp >= p.sell)) : undefined,
                                    buyDay: row.originBuyDate, sellDay: row.originSellDate})}>
                                    <small>{index + 1}.</small> {name(item)}
                                </button>
                                <StockExternalLinks market="KR" symbol={item.stocksNo}/></div>
                                <div className="bt-stock-stats">
                                    <span><BacktestHelp label={tr('order')} help={tr('orderDesc')}/> {item.ranking}</span>
                                    <span><BacktestHelp label={tr('turnover')} help={tr('lowLiquidityValueDesc')}/> {amount(item.lowLiquidityValue)}</span>
                                </div>
                                <div>{exchange && <StockExchangeBadge exchange={exchange} showTooltip={false}/>} {deciles.has(item.stocksId) && <b className="bt-tag">D{deciles.get(item.stocksId)}</b>} {t('stockAnalysis.ranking.MCAP')} {amount(item.marketCap)}</div>
                            </div>
                            <div>
                                <Metric label={tr('buyTick')}>{format(p.buy)}</Metric>
                                <Metric label={tr('buyPrice')}>{amount(p.cost)}</Metric>
                                <Metric label={tr('buyVol')}>{format(p.quantity)}</Metric>
                            </div>
                            <div>
                                <Metric label={tr('sellTick')}>{format(p.sell)}</Metric>
                                <Metric label={tr('sellPrice')}>{amount(p.proceeds)}</Metric>
                                <Metric label={tr('profitPrice')}><b data-direction={direction(p.gain)}>{amount(p.gain)}</b></Metric>
                            </div>
                            <div className="bt-outcome">
                                <div><Rate value={p.cost ? finalRate(p) : null}/> {p.hit && <>(<Rate value={p.scheduledRate}/>)</>}</div>
                                <Metric label={tr('maxFrate')}><Rate value={p.high}/></Metric>
                                <Metric label={tr('minFrate')}><Rate value={p.low}/></Metric>
                            </div>
                        </div>
                        <div className="bt-finance">
                            {figure('revenue', item.salesP, item.qoqSalesP)}
                            {figure('operatingIncome', item.opProfit, item.qoqOpProfit)}
                            {figure('netIncome', item.netIncome, item.qoqNetIncome)}
                        </div>
                    </div>;
                })}
            </div>
            <aside className="bt-balance">
                <Metric label={tr('principal')}>{amount(principal)}</Metric>
                <Metric label={tr('investedAmount')}>{amount(cost)}</Metric>
                <Metric label={tr('uninvestedAmount')}>{amount(principal - cost)}</Metric>
                <Metric label={<BacktestHelp label={tr('profit')} help={tr('profitHelp')}/>}>{net}</Metric>
                <Metric label={<BacktestHelp label={tr('tax')} help={tr('taxHelp')}/>}>{amount(fee)}</Metric>
                <Metric label={tr('finalBalance')}>{amount(principal + gain)}</Metric>
                <div className="bt-index bt-breadth">
                    <b data-direction="up">{tr('upCnt')} {up}</b>
                    <b data-direction="down">{tr('downCnt')} {positions.filter(p => p.gain < 0).length}</b>
                    <b>{tr('gainers')} {positions.length ? Math.round(100 * up / positions.length) : 0}%</b>
                </div>
                {gap && <Metric label={<BacktestHelp label={tr('overnightFrate')} help={tr('gapHelp')}/>}>{gap.rate}% / {gap.deviation.toFixed(2)}%</Metric>}
                <div className="bt-index">
                    <Metric label={tr('maxProfitCnt')}>{positions.filter(p => p.hit).length}</Metric>
                    <Metric label={<BacktestHelp label={tr('minOver')} help={tr('minOverHelp')}/>}><Rate value={Math.min(...high.filter(v => v > query.maxProfitRate))}/></Metric>
                    <Metric label={<BacktestHelp label={tr('maxUnder')} help={tr('maxUnderHelp')}/>}><Rate value={Math.max(...high.filter(v => v < query.maxProfitRate))}/></Metric>
                    <Metric label={<BacktestHelp label={tr('finalLow')} help={tr('finalLowHelp')}/>}><Rate value={Math.min(...final)}/></Metric>
                    <Metric label={<BacktestHelp label={tr('low')} help={tr('lowHelp')}/>}><Rate value={Math.min(...low)}/></Metric>
                </div>
            </aside>
        </div>
        <BacktestDeciles row={row} timing={query.tradeTimingPoint}/>
    </article>;
}

export default function BacktestResults({rows, query, defaults, ...cache}: RefreshProps & {rows: BacktestQuarter[]; query: BacktestQuery; defaults: boolean}) {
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
                {tr(defaults ? 'useStrategyDefault' : 'run')}
                <TradeMultiSelect label={tr('year')} ids={years} onChange={setYears}
                    options={[...new Set(rows.map(r => String(r.year)))].map(value => ({value, label: value}))}/>
                <TradeMultiSelect label={tr('quarterCol')} ids={periods} onChange={setPeriods}
                    options={['1','2','3','4'].map(value => ({value, label: value + 'Q'}))}/>
            </div>
            <BacktestSummary cacheButton={<CacheButton {...cache}/>} result={result} query={query} active={periods} select={setPeriods}/>
        </div>
        {result.quarters.map(data => <QuarterCard {...cache} query={query} key={data.row.year + '-' + data.row.quarter} data={data}/>)}
    </>;
}
