import StockSortHeader, {type StockSort} from './StockSortHeader';
import {JournalFeeForm} from './JournalFees';
import StockListingBadges from './StockListingBadges';
import StockExternalLinks from './StockExternalLinks';
import {Fragment, useState} from 'react';
import {ChevronDown, Search} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {StockMarket, StockSymbol} from '../../services/stockAnalysis';
import {stockCurrencies, stockSymbolCode, stockWatchlistKey} from '../../utils/stockSymbols';
import {TradeJournalIcon} from './stockMenuIcons';
import {directorySector, journalStocks} from './stockDirectory';
import StockWatchlistButton, {type WatchlistActions} from './StockWatchlistButton';
import TradeJournal, {JournalStatus, type Journal} from './TradeJournal';
import {useSidebarQuotes} from './StockSidebarQuote';
import JournalCloseCell from './JournalCloseCell';
import {lastClosedDay} from './journalClose';
import {latestTradeDate, journalGain, tradeTotals} from './useTradeJournal';

interface Props {
    journal: Journal;
    stocks: StockSymbol[];
    directory: StockSymbol[];
    market: StockMarket;
    query: string;
    onSearch: (value: string) => void;
    onOpen: (stock: StockSymbol, tab?: 'chart') => void;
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
    const through = lastClosedDay(market);
    const [limit, setLimit] = useState(50);
    const matches = journalStocks(stocks, directory, query, showSector);
    const searchSymbols = query.trim() ? matches.slice(0, limit).map(stock => stockSymbolCode(stock.symbol)) : [];
    const quotes = useSidebarQuotes([...stocks.map(stock => stock.symbol), ...searchSymbols], market, 60);
    const [selectedSort, setSort] = useState<StockSort<'latest' | 'rate'> | null>(null);
    const sort = selectedSort ?? (query.trim() ? null : {key: 'latest' as const, descending: true});
    const summaries = matches.map(stock => {
        const key = stockWatchlistKey(market, stock.symbol);
        const rows = journal.entries.get(key);
        if (!rows?.length) return {stock, key, count: 0, latest: null, gain: null, rate: null, totals: {BUY: 0, SELL: 0}};
        const totals = tradeTotals(rows);
        const gain = journal.fees.rates && totals.BUY > 0
            ? journalGain(rows, quotes.get(stockSymbolCode(stock.symbol))?.price, journal.fees.rates) : null;
        return {stock, key, count: rows.length, totals, latest: latestTradeDate(rows[0]), gain, rate: gain === null ? null : gain / totals.BUY * 100};
    });
    if (sort) summaries.sort((a, b) => {
        const left = a[sort.key], right = b[sort.key];
        if (left === right) return 0;
        if (left === null) return 1;
        if (right === null) return -1;
        return (left < right ? -1 : 1) * (sort.descending ? -1 : 1);
    });
    const visible = query.trim() ? summaries.slice(0, limit) : summaries;
    const toggle = (key: string) => setExpanded(previous => {
        const next = new Set(previous);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
    });
    return <section className="journal-overview stock-market-colors" data-market={market}>
        <header>
            <h2><TradeJournalIcon size={18}/>{tr('journal.title')}</h2>
            <JournalStatus journal={journal}/>
        </header>
        <div className="journal-filters">
            <label><Search size={16}/><input type="search" value={query} placeholder={tr('search')}
                aria-label={tr('search')} onChange={event => {setLimit(50); onSearch(event.target.value);}}/></label>
            <button className="modal-action-cancel" disabled={!query} onClick={() => onSearch('')}>{tr('ranking.reset')}</button>
            <JournalFeeForm key={market} fees={journal.fees}/>
        </div>
        <div className="journal-scroll">
            <table>
                <thead><tr>
                    <th>{tr('trade.item')}</th><th>{tr('trade.cp')}</th>
                    <StockSortHeader column="latest" label={tr('journal.latest')} sort={sort} onSort={setSort}/>
                    <th>{tr('history.buyAmount')}</th><th>{tr('history.sellAmount')}</th>
                    <StockSortHeader column="rate" label={tr('trade.profit') + ' · ' + tr('trade.rate')} sort={sort} onSort={setSort}/>
                    <th>{tr('journal.title')}</th>
                </tr></thead>
                <tbody>{visible.map(({stock, key, count, totals, gain, rate, latest}) => {
                    const open = expanded.has(key);
                    const sector = showSector && directorySector(stock, i18n.language);
                    return <Fragment key={key}>
                        <tr className="journal-summary" data-open={open}>
                            <td><div>
                                <div className="journal-stock">
                                    <button type="button" onClick={() => onOpen(stock)}>
                                    <strong>{stock.name}</strong></button>
                                    <small>{market === 'KR' && <StockListingBadges symbol={stock.symbol} type={stock.exchange} showTooltip={false}/>}
                                        {sector && <button type="button" className="journal-sector"
                                            aria-label={t('stockAnalysis.openIndexChart', {name: sector.name})}
                                            onClick={() => onOpen(sector, 'chart')}>{sector.name}</button>}
                                        <button type="button" onClick={() => onOpen(stock)}>{stock.symbol}</button></small>
                                </div>
                                <div className="journal-links">
                                    <StockExternalLinks market={market} symbol={stock.symbol}/>
                                    <StockWatchlistButton watchlist={watchlist} market={market} symbol={stock.symbol} name={stock.name}/>
                                </div>
                            </div></td>
                            <JournalCloseCell symbol={stock.symbol} quote={quotes.get(stockSymbolCode(stock.symbol))}
                                through={through} money={money}/>
                            <td>{latest?.slice(0, 10) ?? '–'}</td>
                            {(['BUY', 'SELL'] as const).map(side => <td key={side} data-side={side}>
                                {totals[side] ? money.format(totals[side]) : '–'}
                            </td>)}
                            <td>{gain !== null && rate !== null
                                ? <div className="journal-gain" data-direction={gain > 0 ? 'up' : gain < 0 ? 'down' : undefined}>
                                    <strong>{(gain > 0 ? '+' : '') + rate.toFixed(2)}%</strong>
                                    <span>{money.format(gain)}</span>
                                </div> : '–'}</td>
                            <td><button className="journal-toggle" aria-expanded={open} onClick={() => toggle(key)}
                                aria-label={stock.name + ' ' + (count ? tr('journal.title') + ' ' + count : tr('journal.add'))}>
                                {count ? tr('journal.title') + ' ' + count : '+ ' + tr('journal.add')}<ChevronDown size={14}/>
                            </button></td>
                        </tr>
                        {open && <tr><td colSpan={7} className="journal-expanded">
                            <TradeJournal embedded onCancel={() => toggle(key)} journal={journal} stockKey={key} currency={currency}/>
                        </td></tr>}
                    </Fragment>;
                })}</tbody>
            </table>
            {matches.length > visible.length && <button className="journal-more" onClick={() => setLimit(limit + 50)}>
                {t("common:more")} · {visible.length} / {matches.length} <ChevronDown size={16}/></button>}
            {!visible.length && ready && !journal.loading && <p className="journal-empty">
                {!query.trim() && <TradeJournalIcon size={26} strokeWidth={1.7} aria-hidden="true"/>}
                {tr(query.trim() ? 'radarNoResults' : 'journal.empty')}
            </p>}
        </div>
    </section>;
}
