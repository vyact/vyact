import {useContext} from 'react';
import {stockWatchlistKey} from '../../utils/stockSymbols';
import {StockDirectoryContext} from './StockDetailContext';
import StockIndexBadges from './StockIndexBadges';
import StockExchangeBadge from './StockExchangeBadge';

export default function StockListingBadges({symbol, type, showTooltip = true}: {
    symbol: string; type?: string | null; showTooltip?: boolean;
}) {
    const listing = useContext(StockDirectoryContext).get(stockWatchlistKey('KR', symbol));
    const exchange = listing?.exchange ?? (type === 'KOSPI' || type === 'KOSDAQ' ? type : undefined);
    return <>
        {exchange ? <StockExchangeBadge exchange={exchange} showTooltip={showTooltip}/> : type}
        <StockIndexBadges compact indices={listing?.indices}/>
    </>;
}
