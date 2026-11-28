import {useId, useState} from 'react';
import {Activity, Bitcoin, ChevronDown, createLucideIcon, DollarSign, Droplets, Globe, Landmark, Receipt} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {BankCreditSeries, StockMarket, StockSymbol, MarketIndex} from '../../services/stockAnalysis';
import {GLOBAL_INDICATOR_KEYS, GLOBAL_INDICATOR_SYMBOLS} from '../../utils/stockSymbols';
import BankCreditIndicator from './BankCreditIndicator';
import GlobalMarketRiskBadge from './GlobalMarketRiskBadge';
import StockSparkline from './StockSparkline';
import './GlobalMarketIndicators.css';

const COLLAPSED_STORAGE_KEY = 'vyact:stock-analysis:global-indicators-collapsed';

const GoldBar = createLucideIcon('GoldBar', [
    ['path', {d: 'M4 8 11 4l10 4-7 5Z', fill: '#ffe29a', stroke: 'none', key: 'top'}],
    ['path', {d: 'M4 8l10 5 2 7-14-6Z', fill: '#d99a28', stroke: 'none', key: 'front'}],
    ['path', {d: 'M14 13l7-5 1 6-6 6Z', fill: '#ab6818', stroke: 'none', key: 'side'}],
    ['path', {d: 'm9 8 3-1.7L16 8l-3 1.8Z', fill: '#b87921', stroke: 'none', key: 'stamp'}],
]);

const CopperCoil = createLucideIcon('CopperCoil', [
    ['path', {d: 'M9 3h7a7 9 0 0 1 0 18H9Z', fill: '#a45532', stroke: 'none', key: 'body'}],
    ['path', {d: 'M12 3.7a7 8.3 0 0 1 0 16.6m4-16.6a7 8.3 0 0 1 0 16.6', stroke: '#e7a17a', strokeWidth: 1.25, key: 'windings'}],
    ['ellipse', {cx: 8.5, cy: 12, rx: 7, ry: 9, fill: '#f1ad82', stroke: 'none', key: 'face'}],
    ['ellipse', {cx: 8.5, cy: 12, rx: 3.7, ry: 5.3, fill: '#5c3022', stroke: 'none', key: 'core'}],
]);

const INDICATOR_ICONS = {
    globalEquity: Globe,
    vix: Activity,
    dollar: DollarSign,
    treasury: Landmark,
    highYield: Receipt,
    oil: Droplets,
    copper: CopperCoil,
    gold: GoldBar,
    bitcoin: Bitcoin,
};

export default function GlobalMarketIndicators({market, hidden = false, onOpen, onOpenBankCredit, quotes, failed}: {market: StockMarket; hidden?: boolean; onOpen: (stock: StockSymbol) => void; onOpenBankCredit: (series: BankCreditSeries) => void; quotes: MarketIndex[]; failed: boolean}) {
    const {t, i18n} = useTranslation('main');
    const panelId = useId();
    const [collapsed, setCollapsed] = useState(() => {
        try {return localStorage.getItem(COLLAPSED_STORAGE_KEY) === 'true';} catch {return false;}
    });
    const toggleCollapsed = () => {
        const next = !collapsed;
        setCollapsed(next);
        try {localStorage.setItem(COLLAPSED_STORAGE_KEY, String(next));} catch { /* Keep the current view preference. */ }
    };
    const tr = (key: string) => t(`stockAnalysis.globalIndicators.${key}`);
    const format = (value: number) => value.toLocaleString(i18n.resolvedLanguage, {minimumFractionDigits: 2, maximumFractionDigits: 2});
    return <section className="stock-global stock-market-colors" data-market={market} hidden={hidden} aria-label={tr('title')}>
        <button type="button" className="stock-global-toggle" aria-expanded={!collapsed} aria-controls={panelId} onClick={toggleCollapsed}>
            <Globe className="stock-global-toggle-icon" size={14} aria-hidden="true"/>
            <span>{tr('title')}</span>
            <ChevronDown className="stock-global-toggle-chevron" size={14} aria-hidden="true"/>
        </button>
        <div id={panelId} hidden={collapsed}>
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
            })}<BankCreditIndicator hidden={hidden || collapsed} onOpen={onOpenBankCredit}/></div>
            {failed && <p className="stock-global-error" role="status">{tr('error')}</p>}
        </div>
    </section>;
}
