import {useState} from 'react';
import {ChartNoAxesCombined} from 'lucide-react';
import type {BacktestQuarter} from '../../services/backtest';
import BacktestDecileTable from './BacktestDecileTable';
import BacktestDecileChart from './BacktestDecileChart';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import BacktestHelp from './BacktestHelp';
import {useTradeLabels} from './useTradeLabels';


const rate = (value: number | null) => value == null ? '–' :
    <b data-direction={value > 0 ? 'up' : value < 0 ? 'down' : undefined}>{value > 0 ? '+' : ''}{value.toFixed(2)}%</b>;

export type DailyDeciles = {
    baseDate: string; kospiChangeRate: number; kosdaqChangeRate: number;
    decileResults: NonNullable<BacktestQuarter['decileRangeResults']>;
};

export default function BacktestDeciles({row, timing, onOpenStock}: {
    row: BacktestQuarter | DailyDeciles; timing: string; onOpenStock?: () => void;
}) {
    const {t} = useTradeLabels();
    const tr = (k: string) => t('stockAnalysis.backtest.' + k);
    const [selected, setSelected] = useState<number>();

    const daily = 'baseDate' in row;
    const groups = daily ? row.decileResults : row.decileRangeResults;
    if (!groups?.length) return null;
    const chosen = new Set(daily ? [] : row.finalItems.map(item => item.stocksId));
    const max = Math.max(0.01, ...groups.flatMap(d => [Math.abs(d.changeRate), Math.abs(d.equalWeightRate)]));
    const group = groups.find(d => d.decileRank === selected);
    const groupTitle = (rank: number) => {
        const range = rank === 10 ? tr('BOTTOM') + ' 10%' : tr('TOP') + ' ' + (rank === 1 ? '10%' : (rank - 1) * 10 + '~' + rank * 10 + '%');
        return 'D' + rank + ' ' + t('stockAnalysis.backtest.decileTitle', {range});
    };
    const title = (group ? groupTitle(group.decileRank) : tr('comparison'))
        + ' (' + (daily ? row.baseDate : row.quarter + 'Q' + String(row.year).slice(-2)) + ')';
    const close = () => setSelected(undefined);
    return <div className="bt-distribution">
        <button type="button" className="bt-chart" aria-label={tr('deciles')} onClick={() => setSelected(0)}><ChartNoAxesCombined size={17}/></button>
        <div className="bt-deciles">{groups.map(d => {
            const count = d.selectedCount ?? d.decileStocks?.filter(s => chosen.has(s.stocksId)).length ?? 0;
            const total = d.riseCount + d.flatCount + d.fallCount;
            const share = total ? Math.round(d.riseCount * 100 / total) : 0;
            const rank = d.decileRank;
            const label = groupTitle(rank);
            const range = rank === 1 ? tr('TOP') : rank === 10 ? tr('BOTTOM') : tr('TOP') + ' ' + (rank - 1) * 10 + '~' + rank * 10;
            return <div className="bt-decile" key={d.decileRank} data-selected={daily ? d.changeRate > row.kospiChangeRate : count > 0}>
                <div className="bt-decile-heading">
                    <BacktestHelp iconOnly label={label} help={t('stockAnalysis.backtest.decileHelp', {rank, range})}/>
                    <strong>D{d.decileRank}{count > 0 && ' (' + count + ')'}</strong>
                    <b data-direction={share >= 50 ? 'up' : 'down'}>{share}%</b>
                </div>
                <button type="button" aria-label={label} aria-haspopup="dialog" onClick={() => setSelected(d.decileRank)}>
                    <span>{rate(d.changeRate)} / {rate(d.equalWeightRate)}</span>
                    <small><b data-direction="up">▲ {d.riseCount}</b> · {d.flatCount} · <b data-direction="down">▼ {d.fallCount}</b></small>
                    <i style={{width: Math.abs(d.changeRate) / max * 100 + '%'}} data-direction={d.changeRate >= 0 ? 'up' : 'down'}/>
                </button>
            </div>;
        })}</div>
        {selected !== undefined && <ModalOverlay onClose={close} captureEscape closeOnBackdrop aria-label={title}>
            <div className="stock-memo-dialog stock-market-colors bt-detail" data-table={!!group} data-market="KR">
                <header className="stock-memo-heading"><h2>{title}</h2><ModalCloseButton onClick={close}/></header>
                {group ? <BacktestDecileTable daily={daily} group={group} row={daily ? {originSellDate: row.baseDate} : row} useOpen={timing === 'OP'} close={() => {close(); onOpenStock?.();}}/>
                    : <BacktestDecileChart row={row} timing={timing} select={setSelected}/>}
            </div>
        </ModalOverlay>}
    </div>;
}
