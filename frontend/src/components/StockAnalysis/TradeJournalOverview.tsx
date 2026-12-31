import {chartRowClick} from './chartRowClick';
import AccountRecovery from './AccountRecovery';
import StockSortHeader, {type StockSort} from './StockSortHeader';
import {JournalFeeForm} from './JournalFees';
import TrendInstrument from './TrendInstrument';
import {useState} from 'react';
import {ChevronDown, Search} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {StockMarket, StockSymbol} from '../../services/stockAnalysis';
import {stockCurrencies, stockSymbolCode, stockWatchlistKey} from '../../utils/stockSymbols';
import {TradeJournalIcon} from './stockMenuIcons';
import {directorySector, journalStocks} from './stockDirectory';
import type {WatchlistActions} from './StockWatchlistButton';
import TradeJournal, {JournalStatus, type Journal} from './TradeJournal';
import {useSidebarQuotes} from './StockSidebarQuote';
import JournalCloseRow from './JournalCloseRow';
import {lastClosedDay, type JournalClose} from './journalClose';
import {latestTradeDate, journalValuation, settlementMoney, tradeTotals} from './useTradeJournal';

const direction = (value: number) => value > 0 ? 'up' : value < 0 ? 'down' : undefined;
const formatRate = (rate: number) => (rate > 0 ? '+' : '') + rate.toFixed(2) + '%';

interface Props {
    closes: Map<string, JournalClose>;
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

export default function TradeJournalOverview({closes, journal, stocks, directory, market, query, onSearch, onOpen, ready, showSector, watchlist}: Props) {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string) => t('stockAnalysis.' + key);
    const [expanded, setExpanded] = useState<Set<string>>(new Set());
    const currency = stockCurrencies[market];
    const closeNumber = new Intl.NumberFormat(i18n.language, {maximumFractionDigits: 8});
    const money = new Intl.NumberFormat(i18n.language, {style: 'currency', currency, maximumFractionDigits: 8});
    const settled = settlementMoney(money);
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
        if (!rows?.length) return {stock, key, count: 0, heldValue: 0, latest: null, gain: null, rate: null, totals: {BUY: 0, SELL: 0}};
        const totals = tradeTotals(rows);
        const valuation = journal.fees.rates && totals.BUY > 0
            ? journalValuation(rows, quotes.get(stockSymbolCode(stock.symbol))?.price, journal.fees.rates, currency) : null;
        const gain = valuation?.gain ?? null;
        return {stock, key, heldValue: valuation?.heldValue ?? 0, count: rows.length, totals, latest: latestTradeDate(rows[0]), gain, rate: gain === null ? null : gain / totals.BUY * 100};
    });
    if (sort) summaries.sort((a, b) => {
        const left = a[sort.key], right = b[sort.key];
        if (left === right) return 0;
        if (left === null) return 1;
        if (right === null) return -1;
        return (left < right ? -1 : 1) * (sort.descending ? -1 : 1);
    });
    const aggregate = summaries.reduce((sum, row) => {
        sum.heldValue += row.heldValue;
        sum.buy += row.totals.BUY;
        sum.sell += row.totals.SELL;
        if (row.count && row.gain === null) sum.missing = true;
        sum.gain += row.gain ?? 0;
        return sum;
    }, {heldValue: 0, buy: 0, sell: 0, gain: 0, missing: false});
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
            <button className="modal-action-cancel trade-reset" disabled={!query} onClick={() => onSearch('')}>{tr('trade.budgetReset')}</button>
            <JournalFeeForm key={market} fees={journal.fees}/>
        </div>
        {aggregate.buy > 0 && <div className="journal-totals">
            <span>{tr('journal.totalBuy')} <b data-side="BUY">{settled.format(aggregate.buy)}</b></span>
            <span>{tr('journal.totalSell')} <b data-side="SELL">{settled.format(aggregate.sell)}</b></span>
            <span>{tr('trade.profit')} <b data-direction={direction(aggregate.gain)}>{aggregate.missing ? '–' : settled.format(aggregate.gain)}</b></span>
            <span>{tr('trade.rate')} <b data-direction={direction(aggregate.gain)}>{aggregate.missing ? '–' : formatRate(aggregate.gain / aggregate.buy * 100)}</b></span>
            {!aggregate.missing && aggregate.heldValue > 0 &&
                <AccountRecovery funds={{total: aggregate.heldValue, profit: aggregate.gain}}/>}
        </div>}
        <div className="journal-scroll">
            <table>
                <thead><tr>
                    <th>{tr('trade.item')}</th><th>{tr('trade.cp')}</th>
                    <StockSortHeader column="latest" label={tr('journal.latest')} sort={sort} onSort={setSort}/>
                    <th>{tr('history.buyAmount')}</th><th>{tr('history.sellAmount')}</th>
                    <StockSortHeader column="rate" label={tr('trade.profit') + ' · ' + tr('trade.rate')} sort={sort} onSort={setSort}/>
                    <th>{tr('journal.title')}</th>
                </tr></thead>
                <tbody>{visible.map(({stock, key, count, totals, gain, rate, latest, heldValue}, index) => {
                    const open = expanded.has(key);
                    const sector = showSector ? directorySector(stock, i18n.language) : undefined;
                    return <JournalCloseRow closes={closes} key={key} symbol={stock.symbol} quote={quotes.get(stockSymbolCode(stock.symbol))}
                        through={through} number={closeNumber}>{(closeCell, closingPrice) => <>
                        <tr className="journal-summary" data-open={open} onClick={chartRowClick(() => onOpen(stock))}>
                            <td><TrendInstrument rank={index + 1} market={market} symbol={stock.symbol}
                                name={stock.name} type={stock.exchange} sector={sector?.name} sectorId={stock.sectorId}
                                onOpen={() => onOpen(stock)} watchlist={watchlist}/></td>
                            {closeCell}
                            <td>{latest?.slice(0, 10) ?? '–'}</td>
                            {(['BUY', 'SELL'] as const).map(side => <td key={side} data-side={side}>
                                {totals[side] ? settled.format(totals[side]) : '–'}
                            </td>)}
                            <td>{gain !== null && rate !== null
                                ? <div className="journal-gain" data-direction={direction(gain)}>
                                    <div className="journal-gain-line">
                                        {settled.format(gain)} <strong>({formatRate(rate)})</strong>
                                    </div>
                                    {heldValue > 0 && <AccountRecovery funds={{total: heldValue, profit: gain}}/>}
                                </div> : '–'}</td>
                            <td><button className="journal-toggle" aria-expanded={open} onClick={() => toggle(key)}
                                aria-label={stock.name + ' ' + (count ? tr('journal.title') + ' ' + count : tr('journal.add'))}>
                                {count ? tr('journal.title') + ' ' + count : '+ ' + tr('journal.add')}<ChevronDown size={14}/>
                            </button></td>
                        </tr>
                        {open && <tr><td colSpan={7} className="journal-expanded">
                            <TradeJournal embedded closingPrice={closingPrice} onCancel={() => toggle(key)} journal={journal} stockKey={key} currency={currency}/>
                        </td></tr>}
                    </>}</JournalCloseRow>;
                })}</tbody>
            </table>
            {matches.length > visible.length && <button className="journal-more" onClick={() => setLimit(limit + 50)}>
                {t("common:more")} · {visible.length} / {matches.length} <ChevronDown size={16}/></button>}
            {!visible.length && ready && !journal.loading && !journal.saving && <p className="journal-empty">
                {!query.trim() && <TradeJournalIcon size={26} strokeWidth={1.7} aria-hidden="true"/>}
                {tr(query.trim() ? 'radarNoResults' : 'journal.empty')}
            </p>}
        </div>
    </section>;
}
