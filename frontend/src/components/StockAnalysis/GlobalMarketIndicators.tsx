import {Activity, Bitcoin, DollarSign, Droplets, Gem, Globe, Landmark, Pickaxe, Receipt} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {StockMarket, StockSymbol, MarketIndex} from '../../services/stockAnalysis';
import {GLOBAL_INDICATOR_KEYS, GLOBAL_INDICATOR_SYMBOLS} from '../../utils/stockSymbols';
import GlobalMarketRiskBadge from './GlobalMarketRiskBadge';
import StockSparkline from './StockSparkline';
import './GlobalMarketIndicators.css';

const INDICATOR_ICONS = {
    globalEquity: Globe,
    vix: Activity,
    dollar: DollarSign,
    treasury: Landmark,
    highYield: Receipt,
    oil: Droplets,
    copper: Pickaxe,
    gold: Gem,
    bitcoin: Bitcoin,
};

export default function GlobalMarketIndicators({market, hidden = false, onOpen, quotes, failed}: {market: StockMarket; hidden?: boolean; onOpen: (stock: StockSymbol) => void; quotes: MarketIndex[]; failed: boolean}) {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string) => t(`stockAnalysis.globalIndicators.${key}`);
    const format = (value: number) => value.toLocaleString(i18n.resolvedLanguage, {minimumFractionDigits: 2, maximumFractionDigits: 2});
    return <section className="stock-global stock-market-colors" data-market={market} hidden={hidden} aria-label={tr('title')}>
        <div className="stock-global-grid">{GLOBAL_INDICATOR_SYMBOLS.map(symbol => {
            const key = GLOBAL_INDICATOR_KEYS[symbol];
            const Icon = INDICATOR_ICONS[key];
            const quote = quotes.find(item => item.symbol === symbol);
            const isYield = symbol === '^TNX';
            const change = isYield ? (quote?.change != null ? quote.change * 100 : null) : quote?.changePercent;
            const direction = change == null || change === 0 ? 'flat' : change > 0 ? 'up' : 'down';
            return <button type="button" className="stock-global-card" data-indicator={key} key={symbol} onClick={() => onOpen({symbol, name: tr(key)})}>
                <div className="stock-global-label">
                    <Icon size={14} aria-hidden="true"/>
                    <span className="stock-global-name">{tr(key)}</span>
                    <GlobalMarketRiskBadge quote={quote}/>
                </div>
                <div className="stock-global-value"><strong>{quote?.price != null ? `${format(quote.price)}${isYield ? '%' : ''}` : '—'}</strong>
                    <span className="stock-global-change" data-direction={direction}>{change != null ? `${change > 0 ? '+' : ''}${format(change)}${isYield ? ' bp' : '%'}` : '—'}</span>
                    <StockSparkline closes={quote?.closes} change={change}/>
                </div>
            </button>;
        })}</div>
        {failed && <p className="stock-global-error" role="status">{tr('error')}</p>}
    </section>;
}
