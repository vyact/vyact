import {useEffect, useId, useState} from 'react';
import {Activity, Bitcoin, ChevronDown, createLucideIcon, DollarSign, Droplets, Globe, Landmark, Plus, Receipt, RotateCcw} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {stockAnalysis, type BankCreditSeries, type BankCreditSnapshot, type StockMarket, type StockSymbol, type MarketIndex} from '../../services/stockAnalysis';
import {GLOBAL_INDICATOR_KEYS, REAL_YIELD_SYMBOL} from '../../utils/stockSymbols';
import ActionMenu from '../common/ActionMenu/ActionMenu';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import useVisibleIndicatorSnapshot from './useVisibleIndicatorSnapshot';
import useCachedStockPreferences from './useCachedStockPreferences';
import {isBankCreditCard, normalizeGlobalIndicatorLayout, GLOBAL_INDICATOR_LAYOUT_KEY, type GlobalCard} from './globalIndicatorLayout';
import BankCreditIndicator, {BANK_CREDIT_ICONS} from './BankCreditIndicator';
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

const unavailableBankCredit = (previous: BankCreditSnapshot | undefined): BankCreditSnapshot => ({data: previous?.data ?? null, stale: true});
const unavailableRealYield = (previous: MarketIndex | undefined): MarketIndex => previous
    ? {...previous, stale: true}
    : {symbol: REAL_YIELD_SYMBOL, date: null, price: null, change: null, changePercent: null, closes: [], stale: true};

const INDICATOR_ICONS = {
    globalEquity: Globe,
    vix: Activity,
    dollar: DollarSign,
    treasury: Landmark,
    realYield: Landmark,
    highYield: Receipt,
    oil: Droplets,
    copper: CopperCoil,
    gold: GoldBar,
    bitcoin: Bitcoin,
};

export default function GlobalMarketIndicators({market, hidden = false, onOpen, onOpenBankCredit, quotes, failed}: {market: StockMarket; hidden?: boolean; onOpen: (stock: StockSymbol) => void; onOpenBankCredit: (series: BankCreditSeries) => void; quotes: MarketIndex[]; failed: boolean}) {
    const {t, i18n} = useTranslation('main');
    const panelId = useId();
    const {items: layout, setItems: setLayout, failed: layoutFailed, retry} = useCachedStockPreferences(
        'global-indicator-layout', GLOBAL_INDICATOR_LAYOUT_KEY, normalizeGlobalIndicatorLayout,
    );
    const [menuOpen, setMenuOpen] = useState(false);
    const [dragged, setDragged] = useState<GlobalCard>();
    const [dropTarget, setDropTarget] = useState<GlobalCard>();
    const visible = layout.filter(card => !card.hidden);
    const hiddenCards = layout.filter(card => card.hidden);
    useEffect(() => {if (hidden) setMenuOpen(false);}, [hidden]);
    const [collapsed, setCollapsed] = useState(() => {
        try {return localStorage.getItem(COLLAPSED_STORAGE_KEY) === 'true';} catch {return false;}
    });
    const toggleCollapsed = () => {
        const next = !collapsed;
        setCollapsed(next);
        try {localStorage.setItem(COLLAPSED_STORAGE_KEY, String(next));} catch { /* Keep the current view preference. */ }
    };
    const snapshot = useVisibleIndicatorSnapshot(hidden || collapsed || !visible.some(card => isBankCreditCard(card.id)), stockAnalysis.bankCredit, unavailableBankCredit);
    const realYield = useVisibleIndicatorSnapshot(hidden || collapsed || !visible.some(card => card.id === REAL_YIELD_SYMBOL), stockAnalysis.realYield, unavailableRealYield);
    const move = (source: GlobalCard, target: GlobalCard) => {
        if (source === target) return;
        setLayout(current => {
            const next = [...current];
            const sourceIndex = next.findIndex(card => card.id === source);
            const targetIndex = next.findIndex(card => card.id === target);
            if (sourceIndex < 0 || targetIndex < 0) return current;
            const [entry] = next.splice(sourceIndex, 1);
            next.splice(targetIndex, 0, entry);
            return next;
        });
    };
    const setCardHidden = (id: GlobalCard, hidden: boolean) => {
        setLayout(current => hidden
            ? current.map(card => card.id === id ? {...card, hidden: true} : card)
            : [...current.filter(card => card.id !== id), {id, hidden: false}]);
    };
    const clearDrag = () => {setDragged(undefined); setDropTarget(undefined);};
    const tr = (key: string) => t(`stockAnalysis.globalIndicators.${key}`);
    const format = (value: number) => value.toLocaleString(i18n.resolvedLanguage, {minimumFractionDigits: 2, maximumFractionDigits: 2});
    const cardName = (id: GlobalCard) => isBankCreditCard(id)
        ? tr(`bankCredit.${id === 'balance' ? 'title' : id}`)
        : tr(GLOBAL_INDICATOR_KEYS[id]);
    const renderCard = (symbol: GlobalCard) => {
        if (isBankCreditCard(symbol)) return <BankCreditIndicator series={symbol} snapshot={snapshot} onOpen={() => onOpenBankCredit(symbol)}/>;
        const key = GLOBAL_INDICATOR_KEYS[symbol];
        const Icon = INDICATOR_ICONS[key];
        const isRealYield = symbol === REAL_YIELD_SYMBOL;
        const quote = isRealYield ? realYield : quotes.find(item => item.symbol === symbol);
        const isYield = symbol === '^TNX' || isRealYield;
        const change = isYield ? (quote?.change != null ? quote.change * 100 : null) : quote?.changePercent;
        const direction = change == null || change === 0 ? 'flat' : change > 0 ? 'up' : 'down';
        return <button type="button" className="stock-global-card" data-indicator={key} title={isRealYield ? quote?.date ?? undefined : undefined} onClick={() => onOpen({symbol, name: tr(key)})}>
            <div className="stock-global-label">
                <Icon size={14} aria-hidden="true"/>
                <span className="stock-global-name">{tr(key)}</span>
                <GlobalMarketRiskBadge quote={quote}/>
            </div>
            <div className="stock-global-value"><strong>{quote?.price != null ? `${format(quote.price)}${isYield ? '%' : ''}` : '—'}</strong>
                <span className="stock-global-change" data-direction={direction}>{change != null ? `${change > 0 ? '+' : ''}${format(change)}${isYield ? ' bp' : '%'}` : '—'}</span>
                <StockSparkline closes={quote?.closes} change={change}/>
            </div>
            {isRealYield && quote?.stale && <div className="stock-global-bank-meta">{tr(quote.price == null ? 'bankCredit.unavailable' : 'bankCredit.stale')}</div>}
        </button>;
    };

    return <section className="stock-global stock-market-colors" data-market={market} hidden={hidden} aria-label={tr('title')}>
        <div className="stock-global-heading">
            <button type="button" className="stock-global-toggle" aria-expanded={!collapsed} aria-controls={panelId} onClick={toggleCollapsed}>
                <Globe className="stock-global-toggle-icon" size={15} aria-hidden="true"/>
                <span>{tr('title')}</span>
                <ChevronDown className="stock-global-toggle-chevron" size={16} aria-hidden="true"/>
            </button>
            <button type="button" className="stock-global-reset" onClick={() => {
                setLayout(normalizeGlobalIndicatorLayout([]));
                setMenuOpen(false);
                if (collapsed) toggleCollapsed();
            }}><RotateCcw size={13} aria-hidden="true"/>{tr('resetLayout')}</button>
            <ActionMenu isOpen={menuOpen && !hidden} onOpenChange={setMenuOpen} trigger={<Plus size={14} aria-hidden="true"/>}
                ariaLabel={tr('addIndicator')} triggerClassName="stock-global-add" menuClassName="hist-menu-popup stock-global-add-menu">
                {hiddenCards.length === 0 && <span>{tr('allIndicatorsShown')}</span>}
                {hiddenCards.map(({id}) => {
                    const Icon = isBankCreditCard(id) ? BANK_CREDIT_ICONS[id] : INDICATOR_ICONS[GLOBAL_INDICATOR_KEYS[id]];
                    return <button key={id} type="button" className="hist-menu-item" data-indicator={isBankCreditCard(id) ? 'bankCredit' : GLOBAL_INDICATOR_KEYS[id]} onClick={() => {
                        setCardHidden(id, false);
                        setMenuOpen(false);
                        if (collapsed) toggleCollapsed();
                    }}><Icon size={14} aria-hidden="true"/>{cardName(id)}</button>;
                })}
            </ActionMenu>
        </div>
        {layoutFailed && <button type="button" className="stock-pinned-indices-retry" onClick={retry}>
            {t('stockAnalysis.pinnedIndices.syncFailed')}
        </button>}
        <div id={panelId} hidden={collapsed}>
            <div className="stock-global-grid">{visible.map(({id}, index) => <div key={id}
                className="stock-global-card-slot" draggable data-dragging={dragged === id || undefined}
                data-drop-target={dropTarget === id && dragged !== id || undefined}
                aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown"
                onKeyDown={event => {
                    const offset = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1
                        : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : 0;
                    if (!event.altKey || !offset) return;
                    event.preventDefault();
                    const target = visible[index + offset];
                    if (target) move(id, target.id);
                }}
                onDragStart={event => {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('application/x-vyact-global-indicator', id);
                    setDragged(id);
                }}
                onDragOver={event => {
                    if (!dragged) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    setDropTarget(id);
                }}
                onDragLeave={event => {
                    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                        setDropTarget(current => current === id ? undefined : current);
                    }
                }}
                onDrop={event => {
                    if (!dragged) return;
                    event.preventDefault();
                    move(dragged, id);
                    clearDrag();
                }}
                onDragEnd={clearDrag}>
                {renderCard(id)}
                <ModalCloseButton className="stock-global-remove" aria-label={t('stockAnalysis.globalIndicators.hideIndicator', {name: cardName(id)})}
                    onClick={() => setCardHidden(id, true)}/>
            </div>)}</div>
            {failed && visible.some(card => !isBankCreditCard(card.id)) && <p className="stock-global-error" role="status">{tr('error')}</p>}
        </div>
    </section>;
}
