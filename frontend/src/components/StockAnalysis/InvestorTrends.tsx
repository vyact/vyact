import {InvestorTrendsIcon, StockRankingIcon} from './stockMenuIcons';
import TradeMultiSelect from './TradeMultiSelect';
import {useEffect, useRef, useState} from 'react';
import {measureElement, useVirtualizer} from '@tanstack/react-virtual';
import {useTranslation} from 'react-i18next';
import {Tooltip} from '../common/Tooltip/Tooltip';
import {CalendarDays, ChartNoAxesColumn} from 'lucide-react';
import CustomSelect from '../CustomSelect/CustomSelect';
import ToggleSwitch from '../common/ToggleSwitch/ToggleSwitch';
import {useOpenStockDetail} from './StockDetailContext';
import {DEFAULT_TREND_QUERY, RANK_OPTIONS, type RankQuery, type SectorOption, DEFAULT_VOLUME_PERIOD, VOLUME_PERIODS, volumeRatio, maBounds, MA_PERIODS, validMaRange, loadTrendFilters, saveTrendFilters, TREND_MARKETS, TREND_ORDERS, TREND_GROUPS, investorTrends, TREND_CAPS, TREND_INVESTORS, TREND_PERIODS,
    type TrendRow, type TrendQuery, type TrendResult} from '../../services/investorTrends';
import {formatHistoryQuantity} from './historyNumberFormat';
import CopyIconButton from '../common/CopyIconButton/CopyIconButton';
import StockLoadingIndicator from './StockLoadingIndicator';
import StockExchangeBadge from './StockExchangeBadge';
import StockWatchlistButton, {type WatchlistActions} from './StockWatchlistButton';
import StockExternalLinks from './StockExternalLinks';
import './InvestorTrends.css';

const direction = (value: number | null) => !value ? undefined : value > 0 ? 'up' : 'down';

function TrendTable({result, onOpen, watchlist}: {watchlist: WatchlistActions; result: TrendResult; onOpen: (stock: TrendRow) => void}) {
    const {t, i18n} = useTranslation('main');
    const rank = 'rank' in result.query ? result.query.rank : undefined;
    const trend = 'investor' in result.query ? result.query : undefined;
    const locale = i18n.resolvedLanguage ?? i18n.language;
    const history = (key: string) => t(`stockAnalysis.history.${key}`);
    const amount = (value: number | null) => value === null ? history('unavailable')
        : formatHistoryQuantity(value, locale, key => history(`numberUnits.${key}`));
    const percent = new Intl.NumberFormat(locale, {style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 2});
    const volumePercent = new Intl.NumberFormat(locale, {style: 'percent'});
    const volumeNumber = new Intl.NumberFormat(locale);
    const formatRatio = (ratio: number | null) => ratio == null ? history('unavailable') : volumePercent.format(ratio / 100);
    const basis = (value: number) => t('stockAnalysis.trends.volumeBasis', {days: t('stockAnalysis.rsDays', {value})});
    const period = DEFAULT_VOLUME_PERIOD;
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
                <th>{t('stockAnalysis.symbols')}</th><th>{rank ? t('stockAnalysis.ranking.' + rank) : history('marketCap')}</th>
                {!rank && <th title={t('stockAnalysis.indicators.rs')}>{t('stockAnalysis.rsColumn', {period: t('stockAnalysis.rsDays', {value: 200})})}</th>}
                {TREND_INVESTORS.map(id => <th key={id} data-ranked={id.toUpperCase() === trend?.investor}>
                    {history(`groups.${id}`)}{id.toUpperCase() === trend?.investor && (trend?.order === 'DESC' ? ' ↓' : ' ↑')}
                </th>)}
            </tr></thead>
            <tbody>
            {top > 0 && <tr aria-hidden="true" style={{height: top}}/>}
            {visible.map(({index}) => {
                const item = result.trendItems[index];
                const ratio = volumeRatio(item, period);
                const volumeDetails = <div className="trend-volume-tooltip">
                    <div className="trend-volume-heading">
                        <ChartNoAxesColumn size={16} aria-hidden="true"/>
                        {t('stockAnalysis.volume')}
                        <strong>{item.ttVol == null ? history('unavailable') : volumeNumber.format(item.ttVol)}</strong>
                    </div>
                    {VOLUME_PERIODS.map(days => (
                        <div className="trend-volume-comparison" key={days} data-selected={days === period}>
                            <span>{basis(days)}</span>
                            <strong>{formatRatio(volumeRatio(item, days))}</strong>
                        </div>
                    ))}
                </div>;
                const change = item.beforeCp > 0
                    ? <span data-direction={direction(item.lastCp - item.beforeCp)}>{percent.format(item.lastCp / item.beforeCp - 1)}</span>
                    : null;
                const byRate = rank === 'UP_RATE' || rank === 'DOWN_RATE';
                const korean = locale.startsWith('ko');
                const name = korean ? item.name : item.nameEn || item.name;
                const sector = korean ? item.sectorName || item.sectorNameEn : item.sectorNameEn || item.sectorName;
                const exchange = item.type === 'KOSPI' || item.type === 'KOSDAQ' ? item.type : undefined;
                const open = () => onOpen(item);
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
                    <td>{rank === 'GO_PUB' ? <>{item.pubDate} · {t('stockAnalysis.rsDays', {value: item.days})}</>
                        : byRate ? change : amount(item.marketCap)}
                        <small>{item.lastCp.toLocaleString(locale)} {!byRate && change}</small></td>
                    {!rank && <td>{item.rs200 == null ? history('unavailable') :
                        <strong data-direction={direction(item.rs200)}>{percent.format(item.rs200 / 100)}</strong>}
                        <Tooltip content={volumeDetails} size="medium" hoverOnly interactive={false}>
                            <small className="trend-volume"
                                data-level={ratio == null ? undefined : ratio >= 300 ? 'peak' : ratio >= 200 ? 'high'
                                    : ratio >= 150 ? 'above' : ratio >= 100 ? 'normal' : ratio < 50 ? 'low' : undefined}>
                                {t('stockAnalysis.trends.vol')} {formatRatio(ratio)}
                            </small>
                        </Tooltip>
                    </td>}
                    {TREND_INVESTORS.map(id => {
                        const value = item[`${id}InvWon`];
                        return <td key={id}>
                            <strong data-direction={direction(value)}>{value && value > 0 ? '+' : ''}{amount(value)}</strong>
                            {value != null && result.query.groupDay > 1 && <div className="trend-trading-days">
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

const rankDefaults = {...DEFAULT_TREND_QUERY, rank: 'MCAP', sectors: [] as string[]};

export default function InvestorTrends({ranking, result, onResult, watchlist}: {
    ranking: boolean; watchlist: WatchlistActions;
    result: TrendResult | null; onResult: (result: TrendResult | null) => void;
}) {
    const {t, i18n} = useTranslation('main');
    const dateFormat = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
        year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', timeZone: 'UTC',
    });
    const tr = (key: string) => t(`stockAnalysis.trends.${key}`);
    const history = (key: string) => t(`stockAnalysis.history.${key}`);
    const rankLabel = (key: string) => t('stockAnalysis.ranking.' + key);
    const title = ranking ? rankLabel('title') : tr('title');
    const open = useOpenStockDetail();
    const [sectors, setSectors] = useState<SectorOption[]>([]);
    const [filters, setFilters] = useState<TrendQuery & {rank?: string; sectors?: string[]}>(() => ranking ? rankDefaults : loadTrendFilters());
    const byRate = filters.rank === 'UP_RATE' || filters.rank === 'DOWN_RATE';
    const query = (): RankQuery | TrendQuery => ranking ? {
        market: filters.market, marketCap: filters.marketCap, groupDay: byRate ? filters.groupDay : 1,
        rank: filters.rank ?? 'MCAP', sectors: (filters.sectors ?? []).map(Number),
    } : filters;
    const [applied, setApplied] = useState(query);
    const valid = validMaRange(filters);
    useEffect(() => {
        if (!ranking && valid) saveTrendFilters(filters);
    }, [filters, valid, ranking]);
    const [pending, setPending] = useState(true);
    const [error, setError] = useState('');
    useEffect(() => {
        const controller = new AbortController();
        const {signal} = controller;
        async function load() {
            try {
                if ('rank' in applied) {
                    const {sectors, ...data} = await investorTrends.rankings(applied, signal);
                    if (signal.aborted) return;
                    setSectors(sectors);
                    onResult(data);
                } else {
                    const data = await investorTrends.search(applied, signal);
                    if (!signal.aborted) onResult(data);
                }
            } catch (reason) {
                if (!signal.aborted) setError(reason instanceof Error && reason.message === '409' ? 'settings'
                    : reason instanceof Error && reason.message === '401' ? 'auth' : 'failed');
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
        setApplied(valid ? {...query()} : {...applied});
    };
    const select = (key: 'rank' | 'market' | 'marketCap' | 'investor' | 'order' | 'groupDay', label: string, values: readonly string[], format: (value: string) => string) =>
        <div className="trend-filter"><span>{label}</span>
            <CustomSelect portal ariaLabel={label} value={String(filters[key])} options={values.map(value => ({value, label: format(value)}))}
                onChange={value => setFilters({...filters, [key]: key === 'groupDay' ? Number(value) : value})}/>
        </div>;
    return <section className={`stock-history investor-trends${ranking ? ' ranking' : ''}`} data-market="KR">
        <header className="stock-history-heading">
            <h2>{ranking ? <StockRankingIcon size={18}/> : <InvestorTrendsIcon size={18}/>}{title}</h2>
        </header>
        {error !== 'settings' && <div className="stock-history-summary trend-filters">
            {select('market', t('stockAnalysis.market'), TREND_MARKETS, key => key === 'ALL' ? t('stockAnalysis.allStocks') : key)}
            {select('marketCap', history('marketCap'), TREND_CAPS, key => key === 'ALL' ? t('stockAnalysis.allStocks') : tr(key))}
            {ranking ? <>
                <div className="trend-filter"><span>{rankLabel('sector')}</span>
                    <TradeMultiSelect label={rankLabel('sector')} ids={filters.sectors ?? []}
                        options={sectors.map(item => ({value: String(item.id),
                            label: i18n.resolvedLanguage === 'ko' ? item.name : item.nameEn || item.name}))}
                        onChange={ids => setFilters({...filters, sectors: ids})}/>
                </div>
                {select('rank', rankLabel('by'), RANK_OPTIONS, rankLabel)}
            </> : <>
            {select('investor', history('investor'), TREND_GROUPS, id => history(`groups.${id.toLowerCase()}`))}
            {select('order', tr('rank'), TREND_ORDERS, tr)}
            </>}
            {(!ranking || byRate) && select('groupDay', history('aggregatePeriod'), TREND_PERIODS.map(String), value => t('stockAnalysis.history.summaryDays', {count: Number(value)}))}
            {!ranking && <>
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
            </>}
            <div className="trend-controls">
                {!ranking && <span>{tr('improved')}<ToggleSwitch label={tr('improved')} checked={filters.onlyImproved}
                    onChange={onlyImproved => setFilters({...filters, onlyImproved})}/></span>}
                {result && !pending && !error && <div className="trend-date-range">
                    <CalendarDays size={14} aria-hidden="true"/>
                    <time dateTime={result.startDate}>{dateFormat.format(new Date(result.startDate))}</time>
                    {result.startDate !== result.endDate && <>
                        <span>–</span>
                        <time dateTime={result.endDate}>{dateFormat.format(new Date(result.endDate))}</time>
                    </>}
                </div>}
                {ranking && <button type="button" className="modal-action-cancel" onClick={() => setFilters(rankDefaults)}>{rankLabel('reset')}</button>}
                <button type="button" className="modal-action-submit" disabled={searchDisabled} onClick={refresh}>{tr('search')}</button>
            </div>
        </div>}
        {pending ? <StockLoadingIndicator title={title} iconOnly/> : error ? <div className="stock-history-empty">
            <p role="alert">{t(`stockAnalysis.connection.${error}`)}</p><button className="modal-action-cancel" onClick={refresh}>{t('stockAnalysis.retry')}</button>
        </div> : result && <>
            {result.trendItems.length ? <TrendTable watchlist={watchlist} result={result} onOpen={item => open({
                symbol: item.stocksNo, name: i18n.resolvedLanguage === 'ko' ? item.name : item.nameEn || item.name,
                exchange: item.type === 'KOSPI' || item.type === 'KOSDAQ' ? item.type : undefined,
            })}/> : <p>{t('stockAnalysis.radarNoResults')}</p>}
        </>}
    </section>;
}
