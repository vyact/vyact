import {JournalFeeForm} from './JournalFees';
import StockListingBadges from './StockListingBadges';
import StockExternalLinks from './StockExternalLinks';
import {Fragment, useState} from 'react';
import {ChevronDown, Search} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {StockMarket, StockSymbol} from '../../services/stockAnalysis';
import {stockCurrencies, stockSymbolCode, stockWatchlistKey} from '../../utils/stockSymbols';
import {TradeJournalIcon} from './stockMenuIcons';
import {journalStocks} from './stockDirectory';
import StockWatchlistButton, {type WatchlistActions} from './StockWatchlistButton';
import TradeJournal, {JournalStatus, type Journal} from './TradeJournal';
import {useSidebarQuotes} from './StockSidebarQuote';
import {latestTradeDate, journalGain, tradeTotals} from './useTradeJournal';

interface Props {
    journal: Journal;
    stocks: StockSymbol[];
    directory: StockSymbol[];
    market: StockMarket;
    query: string;
    onSearch: (value: string) => void;
    onOpen: (stock: StockSymbol) => void;
    ready: boolean;
    showSector: boolean;
    watchlist: WatchlistActions;
}

export default function TradeJournalOverview({journal, stocks, directory, market, query, onSearch, onOpen, ready, showSector, watchlist}: Props) {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string) => t('stockAnalysis.' + key);
    const [expanded, setExpanded] = useState<Set<string>>(new Set());
    const currency = stockCurrencies[market];
    const money = new Intl.NumberFormat(i18n.language, {style: 'currency', currency, maximumFractionDigits: 8});
    const quotes = useSidebarQuotes(stocks.map(stock => stock.symbol), market, 60);
    const [limit, setLimit] = useState(50);
    const matches = journalStocks(stocks, directory, query, showSector);
    const visible = query.trim() ? matches.slice(0, limit) : matches;
    const toggle = (key: string) => setExpanded(previous => {
        const next = new Set(previous);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
    });
    return <section className="journal-overview stock-market-colors" data-market={market}>
        <header>
            <h2><TradeJournalIcon size={18}/>{tr('journal.title')} <small>{matches.length}</small></h2>
            <JournalStatus journal={journal}/>
        </header>
        <div className="journal-filters">
            <label><Search size={16}/><input type="search" value={query} placeholder={tr('search')}
                aria-label={tr('search')} onChange={event => {setLimit(50); onSearch(event.target.value);}}/></label>
            <button className="modal-action-cancel" disabled={!query} onClick={() => onSearch('')}>{tr('ranking.reset')}</button>
            <JournalFeeForm key={market} market={market} fees={journal.fees}/>
        </div>
        <div className="journal-scroll">
            <table>
                <thead><tr>
                    <th>{tr('trade.item')}</th><th>{tr('journal.latest')}{!query.trim() && " ↓"}</th>
                    <th>{tr('history.buyAmount')}</th><th>{tr('history.sellAmount')}</th><th>{tr('trade.profit')} · {tr('trade.rate')}</th><th>{tr('journal.title')}</th>
                </tr></thead>
                <tbody>{visible.map(stock => {
                    const key = stockWatchlistKey(market, stock.symbol);
                    const rows = journal.entries.get(key) ?? [];
                    const totals = tradeTotals(rows);
                    const gain = !journal.fees.rates ? null
                        : journalGain(rows, quotes.get(stockSymbolCode(stock.symbol))?.price, journal.fees.rates);
                    const open = expanded.has(key);
                    return <Fragment key={key}>
                        <tr className="journal-summary" data-open={open}>
                            <td><div>
                                <button className="journal-stock" onClick={() => onOpen(stock)}>
                                    <strong>{stock.name}</strong>
                                    <small>{market === 'KR' && <StockListingBadges symbol={stock.symbol} type={stock.exchange} showTooltip={false}/>}
                                        {stock.symbol}</small>
                                </button>
                                <div className="journal-links">
                                    <StockExternalLinks market={market} symbol={stock.symbol}/>
                                    <StockWatchlistButton watchlist={watchlist} market={market} symbol={stock.symbol} name={stock.name}/>
                                </div>
                            </div></td>
                            <td>{rows.length ? latestTradeDate(rows[0]).slice(0, 10) : '–'}</td>
                            {(['BUY', 'SELL'] as const).map(side => <td key={side} data-side={side}>
                                {totals[side] ? money.format(totals[side]) : '–'}
                            </td>)}
                            <td>{gain !== null && totals.BUY > 0
                                ? <div className="journal-gain" data-direction={gain > 0 ? 'up' : gain < 0 ? 'down' : undefined}>
                                    <strong>{(gain > 0 ? '+' : '') + (gain / totals.BUY * 100).toFixed(2)}%</strong>
                                    <span>{money.format(gain)}</span>
                                </div> : '–'}</td>
                            <td><button className="journal-toggle" aria-expanded={open} onClick={() => toggle(key)}
                                aria-label={stock.name + ' ' + (rows.length ? tr('journal.title') + ' ' + rows.length : tr('journal.add'))}>
                                {rows.length ? tr('journal.title') + ' ' + rows.length : '+ ' + tr('journal.add')}<ChevronDown size={14}/>
                            </button></td>
                        </tr>
                        {open && <tr><td colSpan={6} className="journal-expanded">
                            <TradeJournal embedded onCancel={() => toggle(key)} journal={journal} stockKey={key} currency={currency}/>
                        </td></tr>}
                    </Fragment>;
                })}</tbody>
            </table>
            {matches.length > visible.length && <button className="journal-more" onClick={() => setLimit(limit + 50)}>
                {t("common:more")} · {visible.length} / {matches.length} <ChevronDown size={16}/></button>}
            {!visible.length && ready && !journal.loading && <p>{tr(query.trim() ? 'radarNoResults' : 'journal.empty')}</p>}
        </div>
    </section>;
}
