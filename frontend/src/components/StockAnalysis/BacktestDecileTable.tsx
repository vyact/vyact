import {useMemo, useState} from 'react';
import {rankedDecile, decileStats, type Decile} from '../../services/backtestDeciles';
import type {BacktestQuarter} from '../../services/backtest';
import BacktestHelp from './BacktestHelp';
import CustomSelect from '../CustomSelect/CustomSelect';
import {useTradeLabels} from './useTradeLabels';
import {useOpenStockDetail} from './StockDetailContext';
import StockExchangeBadge from './StockExchangeBadge';
import StockExternalLinks from './StockExternalLinks';
import {Rate, useBacktestValues} from './BacktestValues';

export default function BacktestDecileTable({group, row, useOpen, close, daily = false}: {
    daily?: boolean;
    group: Decile; row: Pick<BacktestQuarter, 'originSellDate'> & {originBuyDate?: string}; useOpen: boolean; close: () => void;
}) {
    const {t, format} = useTradeLabels();
    const {tr, amount, financial} = useBacktestValues();
    const open = useOpenStockDetail();
    const all = useMemo(() => rankedDecile(group, useOpen, Date.now() < Date.parse(row.originSellDate)), [group, useOpen, row]);
    const [sort, setSort] = useState('return');
    const [from, setFrom] = useState('1');
    const [count, setCount] = useState(String(all.length));
    const size = Math.floor(all.length / 10);
    const remainder = all.length % 10;
    const ranges = Array.from({length: Math.min(10, all.length)}, (_, i) => {
        const first = i * size + Math.min(i, remainder) + 1;
        const n = size + Number(i < remainder);
        return {value: first + ':' + n, label: 'D' + group.decileRank + ' · ' + (i + 1) + '  (' + first + '–' + (first + n - 1) + ')'};
    });
    const start = Math.max(0, Number(from) - 1);
    const stocks = all.slice(start, start + Math.max(1, Number(count) || all.length));
    if (sort === 'return') stocks.sort((a,b) => (b.change ?? -Infinity) - (a.change ?? -Infinity));
    if (sort === 'endCap') stocks.sort((a,b) => a.endRank - b.endRank);
    const stats = decileStats(stocks);
    const range = ranges.find(r => r.value === from + ':' + count);
    return <>
        <div className="bt-range trade-form">
            <CustomSelect portal ariaLabel={tr('order')} value={sort} onChange={setSort}
                options={['return','startCap','endCap'].map(value => ({value, label: tr(value)}))}/>
            <CustomSelect portal ariaLabel={tr('deciles')} value={range?.value ?? 'all'}
                options={[{value: 'all', label: t('stockAnalysis.allStocks')}, ...ranges]}
                onChange={v => {const [a,b] = v.split(':'); setFrom(b ? a : '1'); setCount(b ?? String(all.length));}}/>
            <label><input type="number" min={1} max={all.length} value={from} onChange={e => setFrom(e.target.value)}/>{tr('from')}</label>
            <label><input type="number" min={1} max={all.length} value={count} onChange={e => setCount(e.target.value)}/>{tr('count')}</label>
        </div>
        <div className="bt-decile-summary">
            <BacktestHelp iconOnly label={tr('weights')} help={tr('weightHelp')}/>
            <span>{tr('weighted')} <Rate signed value={stats.weighted}/></span>
            <span>{tr('equal')} <Rate signed value={stats.equal}/></span>
            <span>{stocks.length} / {all.length}</span>
            <div><b data-direction="up">▲ {stats.up}</b> − {stats.flat} <b data-direction="down">▼ {stats.down}</b></div>
        </div>
        <div className="stock-history-table-scroll">
            <table className="stock-history-table" data-daily={daily}><thead><tr>
                {['item','startPrice','endPrice','return','startCap','endCap'].map(k => <th key={k}>{tr(k)}</th>)}
            </tr></thead><tbody>
                {stocks.map(({item,startPrice,endPrice,startCap,endCap,startRank,endRank,change}, i) =>
                    <tr key={item.stocksId}>
                        <td><div className="bt-identity"><small className="bt-row-number">{i + 1}.</small>
                            {(item.type === 'KOSPI' || item.type === 'KOSDAQ') && <StockExchangeBadge exchange={item.type} showTooltip={false}/>}
                            <button className="trend-stock" onClick={() => {close(); open({symbol: item.stocksNo, name: item.stocksName,
                                buyDay: row.originBuyDate, sellDay: row.originSellDate});}}>{item.stocksName}</button>
                            <StockExternalLinks market="KR" symbol={item.stocksNo}/></div>
                            <small className="bt-row-financials">{daily ? item.sectorName?.trim() || '–' : <>{t('stockAnalysis.financials.revenue')} {financial(item.revenue,item.qoqRevenue)} · {t('stockAnalysis.financials.operatingIncome')} {financial(item.operatingProfit,item.qoqOperatingProfit)}</>}</small>
                        </td>
                        <td>{format(startPrice)}</td><td>{format(endPrice)}</td><td><Rate signed value={change}/></td>
                        <td><div className="bt-cap"><small>{t('stockAnalysis.backtest.capRank', {rank: startRank})}</small>{amount(startCap)}</div></td>
                        <td><div className="bt-cap"><small data-direction={endRank < startRank ? 'up' : endRank > startRank ? 'down' : undefined}>{t('stockAnalysis.backtest.capRank', {rank: endRank})}</small>{amount(endCap)}</div></td>
                    </tr>)}
            </tbody></table>
            {!stocks.length && <p>{tr('noResult')}</p>}
        </div>
    </>;
}
