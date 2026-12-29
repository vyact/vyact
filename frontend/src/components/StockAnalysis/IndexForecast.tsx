import {ArrowDown, CalendarDays, CircleHelp, RefreshCw, SearchX} from 'lucide-react';
import {type ReactNode, useEffect, useMemo, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {TREND_INVESTORS} from '../../services/investorTrends';
import {forecastIndex, nextPeriod, periods, type ForecastQuery, type IndexType, type MsciSignal, type MsciOutlook} from '../../services/indexForecast';
import type {StockSymbol} from '../../services/stockAnalysis';
import {cachedExpiry, expiryDeadline, loadExpiry} from '../../services/futuresExpiry';
import {Tooltip} from '../common/Tooltip/Tooltip';
import CustomSelect from '../CustomSelect/CustomSelect';
import {formatHistoryQuantity} from './historyNumberFormat';
import {useOpenStockDetail} from './StockDetailContext';
import StockDateRange from './StockDateRange';
import TrendInstrument from './TrendInstrument';
import type {WatchlistActions} from './StockWatchlistButton';
import StockLoadingIndicator from './StockLoadingIndicator';
import {IndexForecastIcon} from './stockMenuIcons';
import './IndexForecast.css';

type Result = Awaited<ReturnType<typeof forecastIndex>>;
const direction = (value: number | null) => !value ? undefined : value > 0 ? 'up' : 'down';

function ForecastHelp({title, text, caption, children}: {title: string; text: string; caption?: string; children?: ReactNode}) {
    return <span className="forecast-help">
        <Tooltip placement="below" interactive multiline size="medium" content={
            <span className="forecast-guide">
                <strong>{title}</strong>
                {children ?? text.split('\n').map(line => <span key={line} className={/^(7\/10|200\s*%|0%)/.test(line) ? 'rich-tooltip-callout' : undefined}>{line}</span>)}
                {caption && <span className="rich-tooltip-callout">{caption}</span>}
            </span>
        }>
            <button type="button" aria-label={title} aria-description={text}><CircleHelp size={14}/></button>
        </Tooltip>
        {title}
    </span>;
}

const gradeGroups = {
    strongEntry: 'inclusion', possibleEntry: 'inclusion', nearEntry: 'buffer', exitRisk: 'exclusion',
    past: 'past', reentry: 'note', limitedData: 'note',
};

function StatusHelp({label}: {label: (key: string) => string}) {
    const rows = Object.entries(gradeGroups).map(([grade, group]) => ({
        grade, group, title: label(grade), description: label(grade + 'Help'),
    }));
    return <ForecastHelp title={label('forecastStatus')} text={rows.map(r => r.title + ' ' + r.description).join('\n')}>
        <span className="forecast-legend">
            {rows.map(({grade, group, title, description}) =>
                <span key={grade} className="forecast-legend-row" data-kind={group}>
                    <span className="forecast-status" data-status={group} data-grade={grade}>{title}</span>
                    <span>{description}</span>
                </span>)}
        </span>
    </ForecastHelp>;
}

function IndexHelp({type}: {type: IndexType}) {
    const {t} = useTranslation('main');
    const label = (key: string) => t('stockAnalysis.forecast.' + key);
    const title = type === 'MSCI' ? 'MSCI' : label('marketCap');
    const sections = type === 'MSCI'
        ? [
            [title, label('msciPeriod')], [label('msciBasis'), label('msciBasisHelp')],
            [label('inclusion'), label('msciIn')], [label('exclusion'), label('msciOut')],
        ]
        : [[title, label('capPeriod')], [label('avgMc'), label('capRanks')], [label('thChangeGroup'), label('capChange')]];
    return <span className="forecast-help">
        <Tooltip placement="below" align="start" interactive multiline size="medium" content={
            <span className="forecast-guide">{sections.map(([heading, text]) =>
                <span key={heading}><strong>{heading}</strong>{text}</span>)}</span>
        }>
            <button type="button" aria-label={label('indexType') + ' · ' + title}
                aria-description={sections.flat().join(' ')}><CircleHelp size={15}/></button>
        </Tooltip>
        {label('indexType')}
    </span>;
}

function FuturesExpiry() {
    const {t} = useTranslation('main');
    const [expiry, setExpiry] = useState(cachedExpiry);
    const [loading, setLoading] = useState(!expiry);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (expiry) {
            // Recheck long-lived views without exceeding the browser timer limit.
            const check = () => {
                const remaining = expiryDeadline(expiry) - Date.now();
                if (remaining <= 0) setExpiry(null);
                else timer = window.setTimeout(check, Math.min(remaining, 86_400_000));
            };
            let timer: number | undefined;
            check();
            return () => window.clearTimeout(timer);
        }

        let active = true;
        let retry: number | undefined;
        setLoading(true);
        loadExpiry().then(day => {
            if (active) setExpiry(day);
        }).catch(error => {
            if (active && !['401', '409'].includes(error.message)) {
                retry = window.setTimeout(() => setAttempt(value => value + 1), 30000);
            }
        }).finally(() => {
            if (active) setLoading(false);
        });
        return () => {
            active = false;
            window.clearTimeout(retry);
        };
    }, [expiry, attempt]);

    return <div className="trend-filter forecast-expiry">
        <span>{t('stockAnalysis.forecast.expiry')}</span>
        <div role="status" aria-busy={loading}>
            <CalendarDays size={15} aria-hidden="true"/>
            {expiry ? <StockDateRange start={expiry} end={expiry} showCalendar={false}/> :
                loading ? '…' : t('stockAnalysis.forecast.expiryUnavailable')}
            {!expiry && !loading && <button type="button" aria-label={t('stockAnalysis.retry')}
                title={t('stockAnalysis.retry')} onClick={() => setAttempt(value => value + 1)}>
                <RefreshCw size={14} aria-hidden="true"/>
            </button>}
        </div>
    </div>;
}

const flowFields = {
    for: 'sumForInvWon', ind: 'sumIndInvWon', ins: 'sumInsInvWon', itc: 'sumItcInvWon', pen: 'sumPenInvWon',
} as const;
const capInvestors = ['ind', 'for', 'ins', 'pen'] as const;

type ForecastProps = {watchlist: WatchlistActions; onStocks: (stocks: StockSymbol[]) => void};

const msciColumns = [
    ['hits', 'lastHit'], ['thresholdPrice', 'requiredRise'], ['companyMargin', 'floatMargin'],
    ['reason'], ['companyCap', 'floatCap'],
    ['floatRatio', 'room'], ['turnover', 'ATVR · 12M'],
] as const;

const metricLabels = {
    thresholdPrice: ['inclusion', 'exclusion', 'requiredRise', 'capMet'],
    companyMargin: ['companyMargin', 'floatMargin', '+10%', '−5%'],
} as const;

function MetricHelp({metric, label}: {metric: keyof typeof metricLabels; label: (key: string) => string}) {
    const help = label(metric + 'Help');
    const lines = help.split('\n');
    if (lines.length !== 5) return <ForecastHelp title={label(metric)} text={help}/>;
    const rows = metricLabels[metric].map((key, i) => ({
        title: key.endsWith('%') ? key : label(key), text: lines[i],
        tone: ['inclusion', '+10%'].includes(key) ? 'inclusion' : ['exclusion', '−5%'].includes(key) ? 'exclusion' : 'buffer',
    }));
    const note = lines.at(-1);
    return <ForecastHelp title={label(metric)} text={[...rows.map(r => r.title + ' ' + r.text), note].join('\n')}>
        <span className="forecast-legend">
            {rows.map(row => <span className="forecast-legend-row" key={row.title}>
                <span className="forecast-status" data-status={row.tone}>{row.title}</span>
                <span>{row.text}</span>
            </span>)}
        </span>
        <span className="rich-tooltip-callout">{note}</span>
    </ForecastHelp>;
}

function MsciHeaders() {
    const {t} = useTranslation('main');
    const label = (key: string) => t('stockAnalysis.forecast.' + key);
    return <>{msciColumns.map(([key, detail]) => {
        const help = label(key + 'Help');
        const subtitle = detail === 'ATVR · 12M' ? detail : detail && label(detail);
        return <th key={key} scope="col">
            {key === 'thresholdPrice' || key === 'companyMargin'
                ? <MetricHelp metric={key} label={label}/>
                : <ForecastHelp title={label(key)} text={help}/>}
            {subtitle && <small>{subtitle}</small>}
        </th>;
    })}</>;
}

function MsciMargins({outlook}: {outlook?: MsciOutlook}) {
    const {t, i18n} = useTranslation('main');
    const locale = i18n.resolvedLanguage;
    if (!outlook) return <><td>–</td><td>–</td></>;
    const signed = (n: number | null) => n == null ? '–' : n.toLocaleString(locale, {
        style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 2,
    });
    const {price, requiredChange, companyMargin, floatMargin} = outlook;
    return <>
        <td className="msci-price">
            {price == null ? '–' : price.toLocaleString(locale)}
            <small>{requiredChange === 0 ? t('stockAnalysis.forecast.capMet') : signed(requiredChange)}</small>
        </td>
        <td className="msci-margin">
            <span data-direction={direction(companyMargin)}>{signed(companyMargin)}</span>
            <small data-direction={direction(floatMargin)}>{signed(floatMargin)}</small>
        </td>
    </>;
}

function MsciCells({signal, outlook, amount, end}: {signal?: MsciSignal; outlook?: MsciOutlook; end: string; amount: (n: number | null) => string}) {
    const {t, i18n} = useTranslation('main');
    const label = (key: string) => t('stockAnalysis.forecast.' + key);
    if (!signal) return <td colSpan={msciColumns.length}>{label('unknown')}</td>;
    const pct = (n: number | null, divisor = 1) => n == null ? label('unknown') :
        (n / divisor).toLocaleString(i18n.resolvedLanguage, {style: 'percent', maximumFractionDigits: 2});
    return <>
        <td className="msci-hits" data-current={signal.lastHit === end}>{signal.hits} / {signal.days}<small>{signal.lastHit}</small>
            {signal.priorityHits != null && signal.group !== 'exclusion' &&
                <small>{label('priority')} {signal.priorityHits} / {signal.days}</small>}
        </td>
        <MsciMargins outlook={outlook}/>
        <td className="msci-reason">{signal.reasons.map(key => <div key={key}>{label(key)}</div>)}
            {signal.lastHit !== end && signal.lastHitCutoff != null &&
                <small>{label('cutoffAtHit')} {amount(signal.lastHitCutoff)}</small>}
        </td>
        <td>{amount(signal.companyCap)}<small>{amount(signal.floatCap)}</small></td>
        <td>{pct(signal.fraction)}<small>{pct(signal.room, 100)}</small></td>
        <td>{pct(signal.atvr)}</td>
    </>;
}

export function ForecastTable({result, watchlist, onStocks}: ForecastProps & {result: Result}) {
    const [filter, setFilter] = useState('all');
    const [showFlows, setShowFlows] = useState(false);
    const {t, i18n} = useTranslation('main');
    const locale = i18n.resolvedLanguage || i18n.language;
    const open = useOpenStockDetail();
    const label = (key: string) => t('stockAnalysis.forecast.' + key);
    const amount = (value: number | null) => value == null ? '–' :
        formatHistoryQuantity(value, locale, key => t('stockAnalysis.history.numberUnits.' + key));
    const percent = new Intl.NumberFormat(locale, {style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 2});
    const groups = useMemo(() => {
        const rows = result.rows.map((row, index) => ({
            ...row, rank: index + 1,
            stock: {
                symbol: row.item.stocksNo, exchange: row.item.type,
                name: locale === 'ko' ? row.item.stocksName : row.item.stocksNameEn || row.item.stocksName,
            },
        }));
        return [
            {id: 'all', rows},
            ...(result.mc ? [{id: 'change', rows: rows.filter(row => row.previous !== row.status)}]
                : ['inclusion', 'exclusion', 'buffer', 'past'].map(id => ({id, rows: rows.filter(row => row.status === id)}))),
        ];
    }, [result, locale]);
    const visible = groups.find(group => group.id === filter)?.rows ?? groups[0].rows;
    useEffect(() => {
        onStocks(visible.map(row => row.stock));
    }, [visible, onStocks]);
    useEffect(() => () => onStocks([]), [onStocks]);

    const msci = result.msci;
    const investors = result.mc ? capInvestors : TREND_INVESTORS;
    const screening = !!msci?.cutoff && !showFlows;
    const summary = !!msci?.cutoff && <div className="msci-summary">
        <span>{label('cutoff')} <b>{amount(msci.cutoff)}</b></span>
        <span>{msci.fxMissing ? label('noFx') : 'EM · ' + msci.referenceMonth + ' · $' + amount(msci.referenceUsd ?? null)}</span>
        {msci.referenceFallback && !msci.fxMissing && <span>{label('referenceFallback')}</span>}
        <span>{label('estimate')} · {label('estimatedFif')}</span>
        {msci.liquidityMonth && <span>ATVR · {msci.liquidityMonth}</span>}
        {!!msci.missingFloat && <span>{label('floatCap')} · {label('unknown')} {msci.missingFloat}/{msci.universe}</span>}
        {!!msci.missingRoom && <span>{label('room')} · {label('unknown')} {msci.missingRoom}/{msci.universe}</span>}
    </div>;
    if (!result.rows.length) return <div className="forecast-empty" role="status">
        {summary}
        <SearchX size={30} strokeWidth={1.6} aria-hidden="true"/>
        <strong>{t('stockAnalysis.radarNoResults')}</strong>
    </div>;
    return <>
        <div className="forecast-summary">
            {summary}
            <div className="forecast-tabs" role="group" aria-label={label('title')}>
                {groups.map(group => <button key={group.id} type="button" aria-pressed={filter === group.id}
                    disabled={!group.rows.length} onClick={() => setFilter(group.id)}>
                    {group.id === 'all' ? t('stockAnalysis.allStocks') : label(group.id === 'change' ? 'thChangeGroup' : group.id)} <b>{group.rows.length}</b>
                </button>)}
            </div>
            {!!msci?.cutoff && <div className="forecast-tabs msci-view" role="group" aria-label="MSCI">
                <button type="button" aria-pressed={screening} onClick={() => setShowFlows(false)}>{label('screening')}</button>
                <button type="button" aria-pressed={showFlows} onClick={() => setShowFlows(true)}>{label('thInvestor')}</button>
            </div>}
            <span>{t('stockAnalysis.history.summaryDays', {count: result.totalDays})}</span>
            <StockDateRange start={result.startDate} end={result.endDate}/>
        </div>
        <div className="stock-history-table-scroll" key={filter + String(screening)}>
            <table className="stock-history-table">
                <thead><tr>
                    <th>{label('thStock')}</th>
                    <th>{result.mc ? label('thChangeGroup') : <StatusHelp label={label}/>}</th>
                    {screening && <>
                        <MsciHeaders/>
                    </>}
                    <th>
                        <ForecastHelp title={t('stockAnalysis.close')} text={label('returnHelp')}
                            caption={result.beforeStartDate && result.beforeStartDate + ' → ' + result.endDate}/>
                        <small>{t('stockAnalysis.forecast.periodReturn', {days: result.totalDays})}</small>
                    </th>
                    {!screening && <>
                        {investors.map(key => <th className="forecast-investor" key={key}>{t('stockAnalysis.history.groups.' + key)}</th>)}
                        {result.mc && <>
                            <th>{label('thEx')} · {label('now')}<small>{label('avgMc')}</small></th>
                            <th>{label('thEx')} · {label('max')}<small>{label('min')}</small></th>
                        </>}
                    </>}
                </tr></thead>
                <tbody>{visible.map(({item, stock, status, previous, rank}) => {
                    const badge = status === 'past' && item.signal?.group
                        ? {exclusion: 'pastExclusion', inclusion: 'pastInclusion', buffer: 'pastBuffer'}[item.signal.group]
                        : item.outlook?.grade ?? status;
                    const changed = previous && previous !== status;
                    return <tr key={item.stocksId} onClick={event => {
                        if (!(event.target instanceof Element && event.target.closest('a'))) {
                            open(stock);
                        }
                    }}>
                        <th scope="row"><TrendInstrument rank={rank} name={stock.name} symbol={stock.symbol}
                            type={item.type} watchlist={watchlist}/></th>
                        <td>
                            <Tooltip content={stock.name + ' · ' + (previous ? label(previous) + ' → ' : '') + label(badge)}>
                                <span className="forecast-transition">
                                    {changed && <span>{label(previous)} <ArrowDown size={12} aria-hidden="true"/></span>}
                                    <strong className="forecast-status" data-grade={item.outlook?.grade} data-status={status} data-unchanged={previous === status}>
                                        {label(badge)}
                                    </strong>
                                    {item.outlook?.recentMember && <span className="msci-caution">{label('reentry')}</span>}
                                    {item.outlook?.incomplete && <span className="msci-caution">{label('limitedData')}</span>}
                                </span>
                            </Tooltip>
                        </td>
                        {screening && <MsciCells outlook={item.outlook} end={result.endDate} signal={item.signal} amount={amount}/>}
                        <td>{item.endCp.toLocaleString(locale)}
                            <small data-direction={direction(item.endCp - item.startCp)}>
                                {item.startCp > 0 ? percent.format(item.endCp / item.startCp - 1) : '–'}
                            </small>
                        </td>
                        {!screening && <>
                            {investors.map(key => {
                                const value = item[flowFields[key]] ?? null;
                                return <td key={key} className="forecast-investor">
                                    <strong data-direction={direction(value)}>{value != null && value > 0 ? '+' : ''}{amount(value)}</strong>
                                </td>;
                            })}
                            {result.mc && <>
                                <td>{amount(item.marketCap)}<small>{amount(item.avgMarketCap)}</small></td>
                                <td>{amount(item.maxMarketCap)}<small>{amount(item.minMarketCap)}</small></td>
                            </>}
                        </>}
                    </tr>;
                })}</tbody>
            </table>
        </div>
    </>;
}

export default function IndexForecast({watchlist, onStocks}: ForecastProps) {
    const {t, i18n} = useTranslation('main');
    const label = (key: string) => t('stockAnalysis.forecast.' + key);
    const [type, setType] = useState<IndexType>('MSCI');
    const [month, setMonth] = useState(() => nextPeriod('MSCI'));
    const [query, setQuery] = useState<ForecastQuery>();
    const [result, setResult] = useState<Result>();
    const [error, setError] = useState('');
    const months = new Intl.DateTimeFormat(i18n.resolvedLanguage, {month: 'long'});

    useEffect(() => {
        if (!query) return;
        const controller = new AbortController();
        forecastIndex(query, controller.signal).then(data => {
            if (!controller.signal.aborted) setResult(data);
        }).catch(reason => {
            if (!controller.signal.aborted) setError(reason.message === '504' ? 'timeout' : reason.message === '401' ? 'auth' : reason.message === '409' ? 'settings' : 'failed');
        });
        return () => controller.abort();
    }, [query]);

    function reset() {
        setQuery(undefined);
        setResult(undefined);
        setError('');
    }

    return <section className="stock-history index-forecast" data-market="KR">
        <h2><IndexForecastIcon size={18}/>{label('title')}</h2>
        <form onSubmit={event => {
            event.preventDefault();
            reset();
            setQuery({indexType: type, rebalancingPeriod: month});
        }}>
            <div className="trend-filter"><IndexHelp type={type}/>
                <CustomSelect portal ariaLabel={label('indexType')} value={type}
                    options={[{value: 'MSCI', label: 'MSCI'}, {value: 'MARKET_CAP', label: label('marketCap')}]}
                    onChange={value => {
                        const next = value === 'MSCI' ? 'MSCI' : 'MARKET_CAP';
                        reset(); setType(next); setMonth(nextPeriod(next));
                    }}/>
            </div>
            <div className="trend-filter"><span>{label('rebalancingPeriod')}</span>
                <CustomSelect portal ariaLabel={label('rebalancingPeriod')} value={month}
                    options={periods[type].map(value => ({value, label: months.format(new Date(2000, Number(value) - 1))}))}
                    onChange={value => {reset(); setMonth(value);}}/>
            </div>
            <FuturesExpiry/>
            <button className="modal-action-submit" disabled={!!query && !result && !error}>{label('expectationBtn')}</button>
        </form>
        {error ? <div className="forecast-empty" role="alert">
            <strong>{error === 'timeout' ? t('backendErrors.request_timeout') : t('stockAnalysis.connection.' + error)}</strong>
            <button type="button" className="modal-action-cancel" onClick={() => {
                if (query) {setError(''); setQuery({...query});}
            }}>{t('stockAnalysis.retry')}</button>
        </div>
            : result ? <ForecastTable result={result} watchlist={watchlist} onStocks={onStocks}/> : query && <StockLoadingIndicator title={label('title')} iconOnly/>}
    </section>;
}
