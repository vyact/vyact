import {averageBuyPrice, chartBuyDay, chartSellDay, type Position} from '../../services/manualTrade';
import StockWatchlistButton, {type WatchlistActions} from './StockWatchlistButton';
import StockExternalLinks from './StockExternalLinks';
import TradePriceViews from './TradePriceViews';
import {StockDetails} from './TradeStockDetails';
import {formatTradeTimestamp} from './tradeTimestamp';
import {useTradeLabels} from './useTradeLabels';
import type {PositionEntry} from './useTradeJournal';

interface HeaderProps {
    row: Position;
    watchlist: WatchlistActions;
    gain: number;
    buyDate?: string;
    sellDate?: string;
    source?: string;
}

export function TradePositionHeader({row, watchlist, gain, buyDate, sellDate, source}: HeaderProps) {
    const {name, profit} = useTradeLabels();
    return <header className="trade-line">
        {source && <span className="journal-source">{source}</span>}
        <TradePriceViews showName row={row} buyDay={chartBuyDay(row, buyDate)} sellDay={chartSellDay(row, sellDate)}/>
        <StockWatchlistButton watchlist={watchlist} market="KR" symbol={row.stocksNo} name={name(row)}/>
        <StockExternalLinks market="KR" symbol={row.stocksNo}/>
        <StockDetails row={row}/>
        {profit(gain, row.buyTtP)}
    </header>;
}

export function TradePositionDates({row}: {row: Position}) {
    const {tr} = useTradeLabels();
    return <div className="trade-metrics">{([['buyStart', row.startBuyDate], ['buyEnd', row.endBuyDate],
        ['sellStart', row.startSellDate], ['sellEnd', row.endSellDate]] as const).map(([key, date]) =>
        <span key={key}>{tr(key)} <b>{formatTradeTimestamp(date)}</b></span>)}</div>;
}

export function TradePositionPrices({row}: {row: Position}) {
    const {tr, format} = useTradeLabels();
    return <>{([['buy', averageBuyPrice(row), row.buyTtVol],
        ['sellPrice', Math.floor(row.sellTtP / row.sellTtVol) || 0, row.sellTtVol]] as const).map(([key, price, volume]) =>
        <span key={key}>{tr(key)} <b>{price ? format(price) : '–'} {volume ? '(' + format(volume) + ')' : ''}</b></span>)}</>;
}

export function JournalPosition({entry, watchlist}: {entry: PositionEntry; watchlist: WatchlistActions}) {
    const {tr, format} = useTradeLabels();
    const {position: row, gain, fee, source} = entry;
    return <article className="trade-card trade-position journal-position" data-running={row.status === 'RUNNING'}
        data-finished={row.status === 'FINISH'}>
        <TradePositionHeader row={row} watchlist={watchlist} gain={gain} source={tr(source === 'manual' ? 'title' : 'quarterly')}/>
        <div className="trade-metrics">
            {([['assigned', row.assignedTtP], ['bought', row.buyTtP], ['sold', row.sellTtVol ? row.sellTtP : null],
                ['fee', fee]] as const).map(([key, value]) => <span key={key}>{tr(key)}<b>{format(value)}</b></span>)}
        </div>
        <div className="trade-metrics">
            <span>{tr('buyOp')}<b>{format(row.op)}</b></span>
            <span>{tr('cp')}<b>{format(row.lastP)}</b></span>
            <TradePositionPrices row={row}/>
        </div>
        <TradePositionDates row={row}/>
    </article>;
}
