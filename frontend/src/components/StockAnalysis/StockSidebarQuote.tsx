import {useMemo} from 'react';
import {useTranslation} from 'react-i18next';
import type {MarketSector, StockMarket, StockQuote, StockSymbol} from '../../services/stockAnalysis';
import {isMarketIndexSymbol, stockSymbolCode} from '../../utils/stockSymbols';
import StockExchangeBadge from './StockExchangeBadge';
import useMarketIndexQuotes from './useMarketIndexQuotes';
import useStockGroupQuotes from './useStockGroupQuotes';

type Quote = Pick<StockQuote, 'price' | 'change' | 'regularPrice' | 'regularChange'>;

export function useSidebarQuotes(symbols: string[], market: StockMarket, seconds: number, groupMap?: MarketSector[]) {
    const requested = symbols.map(stockSymbolCode);
    const {quotes} = useStockGroupQuotes(groupMap ? [] : requested, seconds);
    const indices = useMarketIndexQuotes(requested.some(isMarketIndexSymbol) ? [market] : [], seconds);
    const result = new Map<string, Quote>();
    for (const sector of groupMap ?? []) {
        for (const stock of sector.stocks) result.set(stockSymbolCode(stock.symbol), stock);
    }
    for (const quote of quotes) result.set(stockSymbolCode(quote.symbol), quote);
    for (const index of indices) {
        result.set(index.indexSymbol ?? index.symbol, {price: index.price, change: index.changePercent});
    }
    return result;
}

export default function StockSidebarQuote({stock, market, quote, nameFirst = false}: {
    stock: StockSymbol; market: StockMarket; quote?: Quote; nameFirst?: boolean;
}) {
    const {i18n, t} = useTranslation('main');
    const locale = i18n.resolvedLanguage;
    const isKoreanStock = market === 'KR' && !isMarketIndexSymbol(stock.symbol);
    const priceFormat = useMemo(() => new Intl.NumberFormat(locale, {
        maximumFractionDigits: isKoreanStock ? 0 : 2, minimumFractionDigits: market === 'US' ? 2 : 0,
    }), [locale, isKoreanStock, market]);
    const percent = useMemo(() => new Intl.NumberFormat(locale, {
        style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero',
    }), [locale]);
    const price = quote?.regularPrice ?? quote?.price;
    const change = quote?.regularPrice != null ? quote.regularChange : quote?.change;
    const code = <span className="stock-sidebar-code">{stock.symbol}
        {isKoreanStock && stock.exchange && <StockExchangeBadge exchange={stock.exchange}/>}
    </span>;
    const name = <span title={stock.name}>{stock.name}{stock.preferred &&
        <small className="stock-symbol-preferred">{t('stockAnalysis.preferredShare')}</small>}</span>;
    return <span className="stock-sidebar-quote" data-market={market}>
        <span className="stock-sidebar-identity">{nameFirst ? name : code}{nameFirst ? code : name}</span>
        <span className="stock-sidebar-values">
            <span>{price == null ? '—' : priceFormat.format(price)}</span>
            <span data-direction={!change ? 'flat' : change > 0 ? 'up' : 'down'}>
                {change == null ? '—' : percent.format(change / 100)}
            </span>
        </span>
    </span>;
}
