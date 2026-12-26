import {useState} from 'react';
import {ChartNoAxesCombined} from 'lucide-react';
import type {BacktestQuarter} from '../../services/backtest';
import {priceChange} from '../../services/manualTrade';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import {Tooltip} from '../common/Tooltip/Tooltip';
import {useTradeLabels} from './useTradeLabels';
import {useOpenStockDetail} from './StockDetailContext';

const rate = (value: number | null) => value == null ? '–' :
    <b data-direction={value > 0 ? 'up' : value < 0 ? 'down' : undefined}>{value > 0 ? '+' : ''}{value.toFixed(2)}%</b>;

export default function BacktestDeciles({row, useOpen}: {row: BacktestQuarter; useOpen: boolean}) {
    const {t, format} = useTradeLabels();
    const tr = (k: string) => t('stockAnalysis.backtest.' + k);
    const [selected, setSelected] = useState<number>();
    const open = useOpenStockDetail();
    const groups = row.decileRangeResults;
    if (!groups?.length) return null;
    const chosen = new Set(row.finalItems.map(item => item.stocksId));
    const max = Math.max(0.01, ...groups.flatMap(d => [Math.abs(d.changeRate), Math.abs(d.equalWeightRate)]));
    const group = groups.find(d => d.decileRank === selected);
    const title = row.year + ' · ' + row.quarter + 'Q · ' + tr('deciles');
    const close = () => setSelected(undefined);
    const stocks = (group?.decileStocks ?? []).map(item => {
        const buy = useOpen ? item.startOp : item.startCp;
        const sell = useOpen && row.closedQuarter !== 'N' && Date.now() >= Date.parse(row.originSellDate) ? item.endOp : item.endCp;
        return {item, buy, sell, change: priceChange(sell, buy)};
    }).sort((a,b) => (b.change ?? -Infinity) - (a.change ?? -Infinity));
    return <div className="bt-distribution">
        <button type="button" className="bt-chart" aria-label={tr('deciles')} onClick={() => setSelected(0)}><ChartNoAxesCombined size={17}/></button>
        <div className="bt-deciles">{groups.map(d => {
            const count = d.selectedCount ?? d.decileStocks?.filter(s => chosen.has(s.stocksId)).length ?? 0;
            const total = d.riseCount + d.flatCount + d.fallCount;
            const share = total ? Math.round(d.riseCount * 100 / total) : 0;
            return <Tooltip key={d.decileRank} multiline content={tr('deciles') + ' · D' + d.decileRank + '\n' + tr('weights')}>
                <button type="button" data-selected={count > 0} onClick={() => setSelected(d.decileRank)}>
                    <strong>D{d.decileRank}{count > 0 && ' (' + count + ')'} <span data-direction={share >= 50 ? 'up' : 'down'}>{share}%</span></strong>
                    <span>{rate(d.changeRate)} / {rate(d.equalWeightRate)}</span>
                    <small><b data-direction="up">▲ {d.riseCount}</b> · {d.flatCount} · <b data-direction="down">▼ {d.fallCount}</b></small>
                    <i style={{width: Math.abs(d.changeRate) / max * 100 + '%'}} data-direction={d.changeRate >= 0 ? 'up' : 'down'}/>
                </button>
            </Tooltip>;
        })}</div>
        {selected !== undefined && <ModalOverlay onClose={close} captureEscape closeOnBackdrop aria-label={title}>
            <div className="stock-memo-dialog stock-market-colors bt-detail" data-market="KR">
                <header className="stock-memo-heading"><h2>{title}{group && ' · D' + selected}</h2><ModalCloseButton onClick={close}/></header>
                {group ? <>
                    <button type="button" className="modal-action-cancel" onClick={() => setSelected(0)}>{tr('deciles')}</button>
                    <div className="bt-detail-row"><b>{tr('item')} ({stocks.length})</b><b>{tr('buy')}</b><b>{tr('sell')}</b><b>{tr('return')}</b></div>
                    {!stocks.length && <p>{tr('noResult')}</p>}
                    {stocks.map(({item, buy, sell, change}) => <button type="button" key={item.stocksId} className="bt-detail-row"
                        onClick={() => {close(); open({symbol: item.stocksNo, name: item.stocksName, buyDay: row.originBuyDate, sellDay: row.originSellDate});}}>
                        <span>{chosen.has(item.stocksId) && '★ '}{item.stocksName}</span>
                        <span>{format(buy)}</span><span>{format(sell)}</span>{rate(change)}
                    </button>)}
                </> : <>
                    <p>{tr('weights')}</p>
                    {groups.map(d => <button type="button" key={d.decileRank} className="bt-bars" onClick={() => setSelected(d.decileRank)}>
                        <b>D{d.decileRank}</b>
                        <span>{[d.changeRate, d.equalWeightRate].map((v, i) =>
                            <i key={i} data-direction={v >= 0 ? 'up' : 'down'} style={{width: Math.abs(v) / max * 100 + '%'}}/>)}</span>
                        {rate(d.changeRate)}{rate(d.equalWeightRate)}
                    </button>)}
                </>}
            </div>
        </ModalOverlay>}
    </div>;
}
