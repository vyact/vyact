import {Fragment, useState} from 'react';
import {ChevronDown, Search} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {StockMarket, StockSymbol} from '../../services/stockAnalysis';
import {stockCurrencies, stockWatchlistKey} from '../../utils/stockSymbols';
import {TradeJournalIcon} from './stockMenuIcons';
import {matchesStock} from './stockDirectory';
import StockWatchlistButton, {type WatchlistActions} from './StockWatchlistButton';
import TradeJournal, {JournalStatus, type Journal} from './TradeJournal';
import {tradeTotals} from './useTradeJournal';

interface Props {
    journal: Journal;
    stocks: StockSymbol[];
    market: StockMarket;
    query: string;
    onSearch: (value: string) => void;
    onOpen: (stock: StockSymbol) => void;
    ready: boolean;
    showSector: boolean;
    watchlist: WatchlistActions;
}

export default function TradeJournalOverview({journal, stocks, market, query, onSearch, onOpen, ready, showSector, watchlist}: Props) {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string) => t('stockAnalysis.' + key);
    const [expanded, setExpanded] = useState<Set<string>>(new Set());
    const currency = stockCurrencies[market];
    const money = new Intl.NumberFormat(i18n.language, {style: 'currency', currency, maximumFractionDigits: 8});
    const visible = stocks.filter(stock => matchesStock(stock, query, showSector));
    const toggle = (key: string) => setExpanded(previous => {
        const next = new Set(previous);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
    });
    return <section className="journal-overview">
        <header>
            <h2><TradeJournalIcon size={18}/>{tr('journal.title')} <small>{visible.length}</small></h2>
            <JournalStatus journal={journal}/>
        </header>
        <div className="journal-filters">
            <label><Search size={16}/><input type="search" value={query} placeholder={tr('search')}
                aria-label={tr('search')} onChange={event => onSearch(event.target.value)}/></label>
            <button className="modal-action-cancel" disabled={!query} onClick={() => onSearch('')}>{tr('ranking.reset')}</button>
        </div>
        <div className="journal-scroll">
            <table>
                <thead><tr>
                    <th>{tr('trade.item')}</th><th>{tr('journal.latest')} ↓</th>
                    <th>{tr('history.buyAmount')}</th><th>{tr('history.sellAmount')}</th><th>{tr('journal.title')}</th>
                </tr></thead>
                <tbody>{visible.map(stock => {
                    const key = stockWatchlistKey(market, stock.symbol);
                    const rows = journal.entries.get(key)!;
                    const totals = tradeTotals(rows);
                    const open = expanded.has(key);
                    return <Fragment key={key}>
                        <tr className="journal-summary" data-open={open}>
                            <td><div>
                                <button className="journal-stock" onClick={() => onOpen(stock)}>
                                    <strong>{stock.name}</strong><small>{stock.symbol}</small>
                                </button>
                                <StockWatchlistButton watchlist={watchlist} market={market} symbol={stock.symbol} name={stock.name}/>
                            </div></td>
                            <td>{rows[0].date.slice(0, 10)}</td>
                            {(['BUY', 'SELL'] as const).map(side => <td key={side} data-side={side}>
                                {totals[side] ? money.format(totals[side]) : '–'}
                            </td>)}
                            <td><button className="journal-toggle" aria-expanded={open} onClick={() => toggle(key)}
                                aria-label={stock.name + ' ' + tr('journal.title') + ' ' + rows.length}>
                                {tr('journal.title')} {rows.length}<ChevronDown size={14}/>
                            </button></td>
                        </tr>
                        {open && <tr><td colSpan={5} className="journal-expanded">
                            <TradeJournal embedded journal={journal} stockKey={key} currency={currency}/>
                        </td></tr>}
                    </Fragment>;
                })}</tbody>
            </table>
            {!visible.length && ready && !journal.loading && <p>{tr(stocks.length ? 'radarNoResults' : 'journal.empty')}</p>}
        </div>
    </section>;
}
