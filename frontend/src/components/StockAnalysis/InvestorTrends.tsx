import {useEffect, useRef, useState} from 'react';
import {measureElement, useVirtualizer} from '@tanstack/react-virtual';
import {useTranslation} from 'react-i18next';
import {ChartNoAxesCombined, Settings} from 'lucide-react';
import CustomSelect from '../CustomSelect/CustomSelect';
import ToggleSwitch from '../common/ToggleSwitch/ToggleSwitch';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import type {StockSymbol} from '../../services/stockAnalysis';
import {maBounds, MA_PERIODS, validMaRange, loadTrendFilters, saveTrendFilters, TREND_MARKETS, TREND_ORDERS, TREND_GROUPS, investorTrends, TREND_CAPS, TREND_INVESTORS, TREND_PERIODS,
    type TrendQuery, type TrendResult, type TrendSettings} from '../../services/investorTrends';
import {formatHistoryQuantity} from './historyNumberFormat';
import CopyIconButton from '../common/CopyIconButton/CopyIconButton';
import StockLoadingIndicator from './StockLoadingIndicator';
import StockExchangeBadge from './StockExchangeBadge';
import StockWatchlistButton, {type WatchlistActions} from './StockWatchlistButton';
import StockExternalLinks from './StockExternalLinks';
import './InvestorTrends.css';

const EMPTY_SETTINGS: TrendSettings = {origin: '', confirmed: false};
const direction = (value: number | null) => !value ? undefined : value > 0 ? 'up' : 'down';

function TrendConnection({initial, onClose, onSaved}: {
    initial: TrendSettings; onClose: () => void; onSaved: (settings: TrendSettings) => void;
}) {
    const {t} = useTranslation('main');
    const tr = (key: string) => t(`stockAnalysis.trends.${key}`);
    const [origin, setOrigin] = useState(initial.origin);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const request = useRef<AbortController | null>(null);
    useEffect(() => () => request.current?.abort(), []);
    const save = async () => {
        const controller = new AbortController();
        request.current = controller;
        setSaving(true);
        try {
            const settings = await investorTrends.save(origin.trim(), controller.signal);
            if (!controller.signal.aborted) onSaved(settings);
        } catch (reason) {
            if (controller.signal.aborted) return;
            setError(reason instanceof Error && reason.message === '422' ? 'invalid' : 'failed');
            setSaving(false);
        }
    };
    return <ModalOverlay onClose={saving ? undefined : onClose} captureEscape aria-labelledby="trend-settings-title">
        <div className="provider-editor trend-settings" role="dialog" aria-modal="true" aria-labelledby="trend-settings-title">
            <header className="provider-editor-header">
                <div className="provider-editor-title-icon"><ChartNoAxesCombined size={20}/></div>
                <h2 id="trend-settings-title">{tr('settings')}</h2>
                <ModalCloseButton disabled={saving} onClick={onClose}/>
            </header>
            <form onSubmit={event => {event.preventDefault(); void save();}}>
                <div className="trend-fields">
                    <label>{tr('origin')}
                        <input type="url" required disabled={saving} autoComplete="off" spellCheck={false}
                            value={origin} onChange={event => {
                                setError('');
                                setOrigin(event.target.value);
                            }}/>
                    </label>
                    {error && <p role="alert">{tr(error)}</p>}
                </div>
                <footer className="modal-action-footer">
                    <button type="button" className="modal-action-cancel" disabled={saving} onClick={onClose}>{t('common:cancel')}</button>
                    <button type="submit" className="modal-action-submit" disabled={saving || !origin.trim()}>{t('common:save')}</button>
                </footer>
            </form>
        </div>
    </ModalOverlay>;
}

function TrendTable({result, onOpen, watchlist}: {watchlist: WatchlistActions; result: TrendResult; onOpen: (stock: StockSymbol) => void}) {
    const {t, i18n} = useTranslation('main');
    const locale = i18n.resolvedLanguage ?? i18n.language;
    const history = (key: string) => t(`stockAnalysis.history.${key}`);
    const amount = (value: number | null) => value === null ? history('unavailable')
        : formatHistoryQuantity(value, locale, key => history(`numberUnits.${key}`));
    const percent = new Intl.NumberFormat(locale, {style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 2});
    const scrollRef = useRef<HTMLDivElement>(null);
    const rows = useVirtualizer({
        count: result.trendItems.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: () => 70,
        // Hidden rows report zero height while the stock detail is open.
        measureElement: (row, entry, instance) => {
            const height = measureElement(row, entry, instance);
            if (height > 0) return height;
            const index = instance.indexFromElement(row);
            return instance.itemSizeCache.get(instance.options.getItemKey(index)) ?? instance.options.estimateSize(index);
        },
        overscan: 5,
    });
    const visible = rows.getVirtualItems();
    const top = visible[0]?.start ?? 0;
    const bottom = rows.getTotalSize() - (visible[visible.length - 1]?.end ?? 0);
    return <div className="stock-history-table-scroll" ref={scrollRef}>
        <table className="stock-history-table" aria-rowcount={result.trendItems.length + 1}>
            <thead><tr>
                <th>{t('stockAnalysis.symbols')}</th><th>{history('marketCap')}</th>
                <th title={t('stockAnalysis.indicators.rs')}>{t('stockAnalysis.rsColumn', {period: t('stockAnalysis.rsDays', {value: 200})})}</th>
                {TREND_INVESTORS.map(id => <th key={id} data-ranked={id.toUpperCase() === result.query.investor}>
                    {history(`groups.${id}`)}{id.toUpperCase() === result.query.investor && (result.query.order === 'DESC' ? ' ↓' : ' ↑')}
                </th>)}
            </tr></thead>
            <tbody>
            {top > 0 && <tr aria-hidden="true" style={{height: top}}/>}
            {visible.map(({index}) => {
                const item = result.trendItems[index];
                const korean = locale.startsWith('ko');
                const name = korean ? item.name : item.nameEn || item.name;
                const sector = korean ? item.sectorName || item.sectorNameEn : item.sectorNameEn || item.sectorName;
                const exchange = item.type === 'KOSPI' || item.type === 'KOSDAQ' ? item.type : undefined;
                const open = () => onOpen({symbol: item.stocksNo, name, exchange});
                return <tr key={item.stocksNo} data-index={index} aria-rowindex={index + 2} ref={rows.measureElement} onClick={event => {
                    if (!(event.target instanceof Element && event.target.closest('a'))) open();
                }}>
                    <th scope="row">
                        <div className="trend-instrument">
                            <span className="trend-rank">{index + 1}</span>
                            <div className="trend-name">
                                <button type="button" className="trend-stock">{name}</button>
                                <StockExternalLinks market="KR" symbol={item.stocksNo}/>
                            </div>
                            <div className="trend-code">
                                {exchange ? <StockExchangeBadge exchange={exchange}/> : item.type}
                                {sector && <span className="trend-sector">{sector}</span>}
                                <CopyIconButton text={item.stocksNo} className="trend-copy-code" inlineLabels={{
                                    copy: t('stockAnalysis.trends.copyCode', {code: item.stocksNo}),
                                    copied: t('stockAnalysis.trends.codeCopied', {code: item.stocksNo}),
                                    failed: t('stockAnalysis.trends.copyFailed'),
                                }}/>
                            </div>
                            <StockWatchlistButton watchlist={watchlist} market="KR" symbol={item.stocksNo} name={name}/>
                        </div>
                    </th>
                    <td>{amount(item.marketCap)}<small>{item.lastCp.toLocaleString(locale)} {item.beforeCp > 0 &&
                        <span data-direction={direction(item.lastCp - item.beforeCp)}>{percent.format(item.lastCp / item.beforeCp - 1)}</span>}</small></td>
                    <td>{item.rs200 == null ? history('unavailable') :
                        <strong data-direction={direction(item.rs200)}>{percent.format(item.rs200 / 100)}</strong>}</td>
                    {TREND_INVESTORS.map(id => {
                        const value = item[`${id}InvWon`];
                        return <td key={id}>
                            <strong data-direction={direction(value)}>{value && value > 0 ? '+' : ''}{amount(value)}</strong>
                            {result.query.groupDay > 1 && <div className="trend-trading-days">
                                <span data-direction="up"><span>{t('stockAnalysis.trends.buyDays')}</span> <strong>{item[`${id}BuyCnt`]}</strong></span>
                                <span data-direction="down"><span>{t('stockAnalysis.trends.sellDays')}</span> <strong>{item[`${id}SellCnt`]}</strong></span>
                            </div>}
                        </td>;
                    })}
                </tr>;
            })}
            {bottom > 0 && <tr aria-hidden="true" style={{height: bottom}}/>}
            </tbody>
        </table>
    </div>;
}

export default function InvestorTrends({onOpen, result, onResult, watchlist}: {
    watchlist: WatchlistActions;
    onOpen: (stock: StockSymbol) => void; result: TrendResult | null; onResult: (result: TrendResult | null) => void;
}) {
    const {t, i18n} = useTranslation('main');
    const dateFormat = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
        year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', timeZone: 'UTC',
    });
    const tr = (key: string) => t(`stockAnalysis.trends.${key}`);
    const history = (key: string) => t(`stockAnalysis.history.${key}`);
    const [settings, setSettings] = useState<TrendSettings>();
    const [editing, setEditing] = useState(false);
    const [filters, setFilters] = useState(loadTrendFilters);
    const [applied, setApplied] = useState<TrendQuery>(filters);
    const valid = validMaRange(filters);
    useEffect(() => {
        if (valid) saveTrendFilters(filters);
    }, [filters, valid]);
    const [pending, setPending] = useState(true);
    const [error, setError] = useState('');
    useEffect(() => {
        const controller = new AbortController();
        const {signal} = controller;
        async function load() {
            try {
                const connection = await investorTrends.settings(signal);
                if (signal.aborted) return;
                setSettings(connection);
                if (!connection.confirmed) return;
                const data = await investorTrends.search(applied, signal);
                if (!signal.aborted) onResult(data);
            } catch (reason) {
                if (!signal.aborted) setError(reason instanceof Error && reason.message === '401' ? 'auth' : 'failed');
            } finally {
                if (!signal.aborted) setPending(false);
            }
        }
        void load();
        return () => controller.abort();
    }, [applied, onResult]);
    const searchDisabled = pending || !valid;
    const refresh = () => {
        setPending(true);
        setError('');
        onResult(null);
        setApplied(valid ? {...filters} : {...applied});
    };
    const select = (key: 'market' | 'marketCap' | 'investor' | 'order' | 'groupDay', label: string, values: readonly string[], format: (value: string) => string) =>
        <div className="trend-filter"><span>{label}</span>
            <CustomSelect portal ariaLabel={label} value={String(filters[key])} options={values.map(value => ({value, label: format(value)}))}
                onChange={value => setFilters({...filters, [key]: key === 'groupDay' ? Number(value) : value})}/>
        </div>;
    return <section className="stock-history investor-trends" data-market="KR">
        <header className="stock-history-heading">
            <h2><ChartNoAxesCombined size={18}/>{tr('title')}</h2>
            <button className="settings-icon-button" type="button" aria-label={tr('settings')} disabled={pending}
                onClick={() => setEditing(true)}><Settings size={16}/></button>
        </header>
        {editing && <TrendConnection initial={settings ?? EMPTY_SETTINGS} onClose={() => setEditing(false)}
            onSaved={connection => {setSettings(connection); setEditing(false); refresh();}}/>}
        {settings?.confirmed && <div className="stock-history-summary trend-filters">
            {select('market', t('stockAnalysis.market'), TREND_MARKETS, key => key === 'ALL' ? t('stockAnalysis.allStocks') : key)}
            {select('marketCap', history('marketCap'), TREND_CAPS, key => key === 'ALL' ? t('stockAnalysis.allStocks') : tr(key))}
            {select('investor', history('investor'), TREND_GROUPS, id => history(`groups.${id.toLowerCase()}`))}
            {select('order', tr('rank'), TREND_ORDERS, tr)}
            {select('groupDay', history('aggregatePeriod'), TREND_PERIODS.map(String), value => t('stockAnalysis.history.summaryDays', {count: Number(value)}))}
            <div className="trend-filter trend-ma">
                <span>{tr('ma')}</span>
                <CustomSelect portal ariaLabel={tr('ma')} value={String(filters.maPeriod ?? 'ALL')}
                    options={[{value: 'ALL', label: t('stockAnalysis.allStocks')}, ...MA_PERIODS.map(count => ({
                        value: String(count), label: t('stockAnalysis.trends.maDays', {count}),
                    }))]}
                    onChange={value => setFilters({...filters, ...(value === 'ALL'
                        ? {maPeriod: undefined, ...maBounds()}
                        : {maPeriod: Number(value), ...maBounds(filters.maMaxPct ?? 3)})})}/>
            </div>
            <div className="trend-filter trend-deviation">
                <span>{tr('deviation')}</span>
                <label className="trend-bounds">
                    ±
                    <input type="number" inputMode="decimal" step="any" min="0" max="100"
                        disabled={!filters.maPeriod} aria-invalid={!valid} aria-label={tr('deviation')}
                        onKeyDown={event => {
                            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                            event.preventDefault();
                            if (!searchDisabled && !event.repeat) refresh();
                        }}
                        value={filters.maMaxPct ?? ''} onChange={({target}) => {
                            if (target.value === '') setFilters({...filters, ...maBounds()});
                            else if (target.valueAsNumber >= 0) setFilters({...filters, ...maBounds(target.valueAsNumber)});
                        }}/>
                    %
                </label>
            </div>
            <div className="trend-controls">
                <span>{tr('improved')}<ToggleSwitch label={tr('improved')} checked={filters.onlyImproved}
                    onChange={onlyImproved => setFilters({...filters, onlyImproved})}/></span>
                {result && !pending && !error && <div className="trend-date-range">
                    <time dateTime={result.startDate}>{dateFormat.format(new Date(result.startDate))}</time>
                    {' ~ '}
                    <time dateTime={result.endDate}>{dateFormat.format(new Date(result.endDate))}</time>
                </div>}
                <button type="button" className="modal-action-submit" disabled={searchDisabled} onClick={refresh}>{tr('search')}</button>
            </div>
        </div>}
        {pending ? <StockLoadingIndicator title={tr('title')} iconOnly/> : error ? <div className="stock-history-empty">
            <p role="alert">{tr(error)}</p><button className="modal-action-cancel" onClick={refresh}>{t('stockAnalysis.retry')}</button>
        </div> : !settings?.confirmed ? <div className="stock-history-empty">
            <button className="modal-action-cancel" onClick={() => setEditing(true)}>{tr('settings')}</button>
        </div> : result && <>
            {result.trendItems.length ? <TrendTable watchlist={watchlist} result={result} onOpen={onOpen}/> : <p>{t('stockAnalysis.radarNoResults')}</p>}
        </>}
    </section>;
}
