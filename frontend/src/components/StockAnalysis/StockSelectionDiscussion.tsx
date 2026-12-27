import {useTranslation} from 'react-i18next';
import type {StockMarket, StockSymbol} from '../../services/stockAnalysis';
import {selectedTrendContext, type TrendResult} from '../../services/investorTrends';
import StockDiscussionSidebar from './StockDiscussionSidebar';
import TradeMultiSelect from './TradeMultiSelect';

export default function StockSelectionDiscussion({title, stocks, market = 'KR', result, isVisible, onReveal, ids, onChange}: {
    ids: string[]; onChange: (ids: string[]) => void;
    market?: StockMarket; title: string; stocks: StockSymbol[]; result?: TrendResult | null;
    isVisible?: boolean; onReveal?: () => void;
}) {
    const {t} = useTranslation('main');
    const directory = [...new Map(stocks.map(stock => [stock.symbol, stock])).values()];
    const selected = directory.filter(stock => ids.includes(stock.symbol));
    const symbols = selected.map(stock => stock.symbol);
    const label = t('stockAnalysis.groups.selectStocks');
    return <StockDiscussionSidebar market={market} directory={directory} isVisible={isVisible} onReveal={onReveal}
        stock={{symbol: `MARKET-${market}`, name: title}} scopeType="selection"
        groups={symbols.length ? [{id: 'selection', market, name: title, symbols}] : []}
        groupPicker={<TradeMultiSelect bulkActions label={label} placeholder={label} ids={symbols} onChange={onChange}
            options={directory.map(({symbol, name}) => ({value: symbol, label: name + ' · ' + symbol, shortLabel: name}))}/>}
        trendContext={result ? selectedTrendContext(result, symbols) : undefined}/>;
}
