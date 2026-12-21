import {useState} from 'react';
import {ChartNoAxesCombined} from 'lucide-react';
import type {Strategy} from '../../services/manualTrade';
import {MARKET_INDEX_LABELS} from './marketIndexLabels';
import {TradePriceDialog} from './TradePriceViews';
import {useTradeLabels} from './useTradeLabels';

export default function QuarterlyIndices({strategy}: {strategy: Strategy}) {
    const {format, t} = useTradeLabels();
    const [selected, setSelected] = useState<typeof MARKET_INDEX_LABELS.KR[number]>();
    const [kospi, kosdaq] = MARKET_INDEX_LABELS.KR;
    return <div className="trade-metrics quarterly-indices">
        {([
            [kospi, strategy.spiOp, strategy.spiEndOp, strategy.spiOpPbr, strategy.spiCpPbr],
            [kosdaq, strategy.daqOp, strategy.daqEndOp, strategy.daqOpPbr, strategy.daqCpPbr],
        ] as const).map(([index, start, end, from, to]) => {
            const change = start != null && start > 0 && end != null ? (end / start - 1) * 100 : null;
            const direction = change ? (change > 0 ? 'up' : 'down') : undefined;
            return <button key={index.symbol} type="button" onClick={() => setSelected(index)}>
                <span data-direction={direction}><ChartNoAxesCombined size={14}/>{t('stockAnalysis.' + index.key)}</span>
                <b data-direction={direction}>{format(end)} {change != null ? '(' + change.toFixed(2) + '%)' : null}</b>
                <small>PBR {format(from)} → {format(to)}</small>
            </button>;
        })}
        {selected && <TradePriceDialog view="buyChart" close={() => setSelected(undefined)}
            row={{stocksNo: selected.symbol, stocksName: t('stockAnalysis.' + selected.key)}}
            buyDay={strategy.buyDate ?? ''} sellDay={strategy.sellDate}/>}
    </div>;
}
