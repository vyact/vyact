import {positionCounts, type Position} from '../../services/manualTrade';
import {useTradeLabels} from './useTradeLabels';

export default function TradeCounts({positions}: {positions: Position[]}) {
    const {tr} = useTradeLabels();
    const counts = positionCounts(positions);
    return <div className="trade-counts trade-totals">
        <span>{tr('totalStocks')} <b>{counts.total}</b></span>
        <span>{tr('holding')} <b>{counts.holding}</b></span>
        <span>{tr('sell')} <b>{counts.sold}</b></span>
    </div>;
}
