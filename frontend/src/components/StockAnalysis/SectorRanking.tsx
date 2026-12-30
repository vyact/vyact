import {Fragment, useEffect, useMemo, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {ChevronDown} from 'lucide-react';
import {investorTrends, type SectorRankRow, type TrendResult} from '../../services/investorTrends';
import {sectorIndexSymbol, type SectorWeight} from '../../utils/stockSymbols';
import {formatHistoryQuantity} from './historyNumberFormat';
import {useOpenStockDetail} from './StockDetailContext';
import {SectorRankingIcon} from './stockMenuIcons';
import SectorWeightSelect from './SectorWeightSelect';
import StockDateRange from './StockDateRange';
import StockLoadingIndicator from './StockLoadingIndicator';
import CustomSelect from '../CustomSelect/CustomSelect';
import TradeMultiSelect from './TradeMultiSelect';
import type {WatchlistActions} from './StockWatchlistButton';
import {TrendTable} from './InvestorTrends';
import {sectorSearchStocks, sectorMemberPeriod, sectorMemberQuery, periods, rankedSectors, type Metric, type Sort} from './sectorRankingData';
import {stockAnalysis, type StockSymbol, type MarketSector} from '../../services/stockAnalysis';
import {stockSnapshotCache} from '../../services/stockSnapshotCache';
import StockFindDialog from './StockFindDialog';
import './SectorRanking.css';

type MemberTarget = {sectorId: number; symbol: string};

function InlineMembers({id, groupDay, expanded, colSpan, watchlist, target}: {
    target?: MemberTarget;
    id: number; groupDay: typeof periods[number]; expanded: boolean; colSpan: number; watchlist: WatchlistActions;
}) {
    const {t} = useTranslation('main');
    const [result, setResult] = useState<TrendResult | null>();
    useEffect(() => {
        if (!expanded || result !== undefined) return;
        const controller = new AbortController();
        const {signal} = controller;
        void investorTrends.rankings(sectorMemberQuery(id, groupDay), signal)
            .then(data => {if (!signal.aborted) setResult(data);})
            .catch(() => {if (!signal.aborted) setResult(null);});
        return () => controller.abort();
    }, [id, groupDay, expanded, result]);
    const panel = useRef<HTMLTableRowElement>(null);
    useEffect(() => {
        if (target) panel.current?.scrollIntoView({block: 'center', inline: 'nearest'});
    }, [target, result]);
    if (!expanded) return null;
    const missing = target && result && !result.trendItems.some(item => item.stocksNo === target.symbol);
    return <tr ref={panel} className="sector-rank-members"><td colSpan={colSpan}>
        <div className="investor-trends ranking">
            {result === null ? <div role="alert">{t('stockAnalysis.connection.failed')}
                <button type="button" className="modal-action-cancel" onClick={() => setResult(undefined)}>
                    {t('stockAnalysis.retry')}
                </button>
            </div> : !result ? <StockLoadingIndicator title={t('stockAnalysis.symbols')} iconOnly/>
                : result.trendItems.length ? <>
                    {missing && <div role="status">{target.symbol} · {t('stockAnalysis.sectorRankMissing')}</div>}
                    <TrendTable result={result} watchlist={watchlist} target={target}/>
                </>
                : <span>{t('stockAnalysis.radarNoResults')}</span>}
        </div>
    </td></tr>;
}

const defaultWeight: SectorWeight = 'E';
const defaultSort: Sort = {key: 'rate1', descending: true};

export default function SectorRanking({directory, watchlist, onMembers}: {directory: StockSymbol[]; watchlist: WatchlistActions; onMembers: (id: number) => void}) {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string) => t(`stockAnalysis.${key}`);
    const locale = i18n.resolvedLanguage ?? i18n.language;
    const open = useOpenStockDetail();
    const [weight, setWeight] = useState<SectorWeight>(defaultWeight);
    const [sort, setSort] = useState(defaultSort);
    const [selected, setSelected] = useState<string[]>([]);
    const [expanded, setExpanded] = useState<number[]>([]);
    const [target, setTarget] = useState<MemberTarget>();
    const [memberVersion, setMemberVersion] = useState(0);
    const resetMembers = () => {
        setTarget(undefined);
        setExpanded([]);
        setMemberVersion(v => v + 1);
    };
    const changeSort = (next: Sort) => {
        if (next.key === sort.key && next.descending === sort.descending) return;
        resetMembers();
        setSort(next);
    };
    const scroll = useRef<HTMLDivElement>(null);
    const reset = () => {
        setWeight(defaultWeight);
        setSort(defaultSort);
        setSelected([]);
        resetMembers();
        scroll.current?.scrollTo(0, 0);
    };
    const [version, setVersion] = useState(0);
    const [data, setData] = useState<{weight: SectorWeight; version: number; rows?: SectorRankRow[]; error?: string}>();
    useEffect(() => {
        const controller = new AbortController();
        const {signal} = controller;
        void investorTrends.sectorRanks(weight === 'M' ? 'MARKET_CAP' : 'EQUAL', signal).then(rows => {
            if (!signal.aborted) setData({weight, version, rows});
        }).catch(reason => {
            if (!signal.aborted) setData({weight, version, error: reason?.message === '401' ? 'auth'
                : reason?.message === '409' ? 'settings' : 'failed'});
        });
        return () => controller.abort();
    }, [weight, version]);
    const result = data?.weight === weight && data.version === version ? data : undefined;
    const surface = useRef<HTMLElement>(null);
    const [mapSectors, setMapSectors] = useState<MarketSector[]>(() => stockSnapshotCache.readMap('KR', locale)?.sectors ?? []);
    const searchableStocks = useMemo(() => sectorSearchStocks(directory, result?.rows ?? [], mapSectors),
        [directory, result, mapSectors]);
    const mapRequest = useRef<AbortController | null>(null);
    useEffect(() => () => mapRequest.current?.abort(), []);
    const prepareSearch = () => {
        if (searchableStocks.length || mapRequest.current) return;
        const controller = new AbortController();
        mapRequest.current = controller;
        void stockAnalysis.sectorMap('KR', controller.signal, locale)
            .then(map => {if (!controller.signal.aborted) setMapSectors(map.sectors);})
            .catch(() => setMapSectors([]))
            .finally(() => {mapRequest.current = null;});
    };
    const locate = ({sectorId, symbol}: StockSymbol) => {
        if (sectorId == null) return;
        const id = String(sectorId);
        if (selected.length && !selected.includes(id)) setSelected([...selected, id]);
        setExpanded(ids => ids.includes(sectorId) ? ids : [...ids, sectorId]);
        setTarget({sectorId, symbol});
        scroll.current?.focus({preventScroll: true});
    };
    const sectorName = (row: SectorRankRow) => locale.startsWith('ko') ? row.name : row.nameEn || row.name;
    const options = (data?.rows ?? []).map(row => ({value: String(row.sectorId), label: sectorName(row)}))
        .sort((a, b) => a.label.localeCompare(b.label, locale));
    const groupDay = sectorMemberPeriod(sort.key);
    const rows = rankedSectors(result?.rows ?? [], sort, selected);
    const day = result?.rows?.[0]?.day;
    const days = (value: number) => t('stockAnalysis.rsDays', {value});
    const columns: [Metric, string][] = [
        ['cp', tr('close')], ...periods.map((n): [Metric, string] => [`rate${n}`, days(n) + ' (%)']),
        ['tradingValue', tr('history.tradingValue')], ['rs200', t('stockAnalysis.rsColumn', {period: days(200)})],
        ['upCnt', tr('sectorUp')], ['downCnt', tr('sectorDown')], ['flatCnt', tr('sectorFlat')],
    ];
    const number = new Intl.NumberFormat(locale, {maximumFractionDigits: 2});
    const signed = new Intl.NumberFormat(locale, {maximumFractionDigits: 2, signDisplay: 'exceptZero'});
    const format = (key: Metric, value: number | null) => {
        if (value == null) return tr('history.unavailable');
        if (key === 'tradingValue') return formatHistoryQuantity(value, locale, unit => tr('history.numberUnits.' + unit));
        if (key.startsWith('rate')) return signed.format(value) + '%';
        return number.format(value);
    };
    const title = tr('sectorRankTitle');
    return <section ref={surface} className="stock-history ranking sector-ranking" data-market="KR">
        <StockFindDialog surface={surface} onOpen={prepareSearch} stocks={searchableStocks} title={tr('sectorRankSearch')} onSelect={locate}/>
        <header className="stock-history-heading">
            <h2><SectorRankingIcon size={18}/>{title}</h2>
            <p>{tr('sectorRankAsOf')}</p>
        </header>
        <div className="stock-history-summary trend-filters">
            <div className="trend-filter">
                <SectorWeightSelect label={tr('weightMethod')} value={weight} onChange={next => {
                    if (next !== weight) {
                        resetMembers();
                        setWeight(next);
                    }
                }}/>
            </div>
            <div className="trend-filter">
                <span>{tr('ranking.sector')}</span>
                <TradeMultiSelect label={tr('ranking.sector')} options={options} ids={selected} disabled={!options.length}
                    onChange={ids => {resetMembers(); setSelected(ids); scroll.current?.scrollTo(0, 0);}}/>
            </div>
            <div className="trend-filter">
                <span>{tr('ranking.by')}</span>
                <CustomSelect portal ariaLabel={tr('ranking.by')} value={sort.key}
                    options={columns.filter(([key]) => key !== 'cp').map(([value, label]) => ({value, label}))}
                    onChange={key => changeSort({key: key as Sort['key'], descending: true})}/>
            </div>
            <div className="trend-controls">
                {day && <StockDateRange start={day} end={day}/>}
                <button type="button" className="modal-action-cancel" onClick={reset}>{tr('ranking.reset')}</button>
                <button type="button" className="modal-action-submit" disabled={!result}
                    onClick={() => {resetMembers(); setVersion(v => v + 1);}}>{tr('trends.search')}</button>
            </div>
        </div>
        {!result ? <StockLoadingIndicator title={title} iconOnly/> : result.error ?
            <p role="alert">{tr('connection.' + result.error)}</p> : !rows.length ? <p>{tr('noPrices')}</p> :
            <div ref={scroll} tabIndex={-1} className="stock-history-table-scroll"><table className="stock-history-table" aria-label={title}>
                <thead><tr className="sector-rank-row"><th scope="col">{tr('ranking.sector')}</th>
                    {columns.map(([key, label]) => key === 'cp' ? <th key={key} scope="col">{label}</th> :
                    <th key={key} scope="col"
                        aria-sort={sort.key !== key ? 'none' : sort.descending ? 'descending' : 'ascending'}>
                        <button type="button" onClick={() => changeSort({key, descending: key !== sort.key || !sort.descending})}>
                            {label}{key === sort.key && <span className="custom-select-arrow" aria-hidden="true">▼</span>}
                        </button>
                    </th>)}
                    <th scope="col">{tr('symbols')}</th>
                </tr></thead>
                <tbody>{rows.map((row, index) => {
                    const name = sectorName(row);
                    const membersLabel = name + ' · ' + tr('symbols');
                    const isOpen = expanded.includes(row.sectorId);
                    const chart = () => open({name, symbol: sectorIndexSymbol(row.sectorId, weight)});
                    const toggle = () => {
                        if (target?.sectorId === row.sectorId) setTarget(undefined);
                        setExpanded(ids => isOpen ? ids.filter(id => id !== row.sectorId) : [...ids, row.sectorId]);
                    };
                    return <Fragment key={row.sectorId}>
                    <tr className="sector-rank-row">
                        <th scope="row"><div className="sector-rank-name">
                            <button type="button" onClick={chart} aria-label={t('stockAnalysis.openIndexChart', {name})}>
                                <span>{index + 1}</span>{name}
                            </button>
                            <button type="button" aria-expanded={isOpen} aria-label={membersLabel} onClick={toggle}>
                                {tr('symbols')}<ChevronDown size={13} aria-hidden="true"/>
                            </button>
                        </div></th>
                        {columns.map(([key]) => {
                            const value = row[key];
                            const signedValue = key.startsWith('rate') || key === 'rs200';
                            return <td key={key} data-direction={signedValue && value ? value > 0 ? 'up' : 'down' : undefined}>
                                {format(key, value)}
                            </td>;
                        })}
                        <td className="sector-rank-action"><button type="button" aria-label={name + ' · ' + tr('ranking.title')}
                            onClick={() => onMembers(row.sectorId)}>{tr('ranking.title')}</button></td>
                    </tr>
                    <InlineMembers key={memberVersion} id={row.sectorId} groupDay={groupDay} expanded={isOpen}
                        target={target?.sectorId === row.sectorId ? target : undefined} colSpan={columns.length + 2} watchlist={watchlist}/>
                    </Fragment>;
                })}</tbody>
            </table></div>}
    </section>;
}
