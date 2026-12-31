import type {AnalysisPanelProps} from './StockDiscussionPanel';
import type {JournalPriceLoader} from './journalAnalysis';
import type {TradePrice} from '../../services/manualTrade';
import {useTranslation} from 'react-i18next';
import type {StockMarket, StockSymbol} from '../../services/stockAnalysis';
import {selectedTrendContext, type TrendResult} from '../../services/investorTrends';
import StockDiscussionSidebar from './StockDiscussionSidebar';
import TradeMultiSelect from './TradeMultiSelect';

export default function StockSelectionDiscussion({title, loadJournalPrices, tradePrices, stocks, market = 'KR', result, ids, onChange, ...panelProps}: AnalysisPanelProps & {
    loadJournalPrices?: JournalPriceLoader;
    tradePrices?: TradePrice[];
    ids: string[]; onChange: (ids: string[]) => void;
    market?: StockMarket; title: string; stocks: StockSymbol[]; result?: TrendResult | null;
}) {
    const {t} = useTranslation('main');
    const directory = [...new Map(stocks.map(stock => [stock.symbol, stock])).values()];
    const selected = directory.filter(stock => ids.includes(stock.symbol));
    const symbols = selected.map(stock => stock.symbol);
    const selectedSymbols = new Set(symbols);
    const prices = tradePrices?.filter(row => selectedSymbols.has(row.symbol) && (row.average_buy || row.close))
        .map(({symbol, average_buy, held_shares, close, buy_end_date, planned_sell_date}) =>
            ({symbol, average_buy, held_shares, close, buy_end_date, planned_sell_date}));
    const label = t('stockAnalysis.groups.selectStocks');
    return <StockDiscussionSidebar market={market} directory={directory} {...panelProps}
        stock={{symbol: `MARKET-${market}`, name: title}} scopeType="selection" tradePrices={loadJournalPrices ? signal => loadJournalPrices(symbols, signal) : prices}
        groups={symbols.length ? [{id: 'selection', market, name: title, symbols}] : []}
        groupPicker={<TradeMultiSelect bulkActions label={label} placeholder={label} ids={symbols} onChange={onChange}
            options={directory.map(({symbol, name}) => ({value: symbol, label: name + ' · ' + symbol, shortLabel: name}))}/>}
        trendContext={result ? selectedTrendContext(result, symbols) : undefined}/>;
}
