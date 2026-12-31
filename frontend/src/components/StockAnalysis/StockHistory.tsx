import {stockDateWithWeekday} from './formatStockDate';
import CopyIconButton from '../common/CopyIconButton/CopyIconButton';
import {useMemo, useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {DailyPrice, StockMarket} from '../../services/stockAnalysis';
import CustomSelect from '../CustomSelect/CustomSelect';
import ToggleSwitch from '../common/ToggleSwitch/ToggleSwitch';
import {availableInvestorGroups, HISTORY_PAGE_SIZE, HISTORY_PERIODS, INVESTOR_GROUPS, INVESTOR_SUMMARY_PERIODS, historyChangePercent, investorPeriodStats, isFiniteValue, tradeValue} from './historyData';
import {formatHistoryQuantity} from './historyNumberFormat';
import {readHistoryPreferences, saveHistoryPreferences} from './historyPreferences';
import './StockHistory.css';

const SCROLL_LOAD_THRESHOLD = 120;
const PRICE_FIELDS = ['open', 'high', 'low', 'close', 'volume'] as const;

export default function StockHistory({rows, market, separateTradingValue = false}: {separateTradingValue?: boolean; rows: DailyPrice[]; market: StockMarket}) {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string, options: Record<string, unknown> = {}) => t(`stockAnalysis.history.${key}`, options);
    const [preferences, setPreferences] = useState(readHistoryPreferences);
    const {period, investors} = preferences;
    const [visibleCount, setVisibleCount] = useState(HISTORY_PAGE_SIZE);
    const updatePreferences = (next: typeof preferences) => {
        setPreferences(next);
        saveHistoryPreferences(next);
    };
    const [closeOnly, setCloseOnly] = useState(true);
    const sorted = useMemo(() => [...rows].sort((a, b) => a.day.localeCompare(b.day)), [rows]);
    const groups = useMemo(() => availableInvestorGroups(sorted), [sorted]);
    const hasInvestors = groups.length > 0;
    const hasMarketCap = sorted.some(row => isFiniteValue(row.marketCap));
    const hasLoanBalance = sorted.some(row => isFiniteValue(row.loanBalanceVolume) || isFiniteValue(row.loanBalanceAmount));
    const hasVolume = separateTradingValue || sorted.some(row => (row.volume ?? 0) > 0 || (row.tradingValue ?? 0) > 0);
    const availablePriceFields = hasInvestors
        ? closeOnly ? PRICE_FIELDS.filter(field => field === 'close' || field === 'volume') : PRICE_FIELDS
        : ['close', 'changePercent', 'volume'] as const;
    const priceFields = availablePriceFields.filter(field => field !== 'volume' || hasVolume);
    const summaryGroups = groups.filter(group => investors === 'all' || investors.includes(group));
    const visibleRows = useMemo(() => [...sorted].reverse().slice(0, visibleCount), [sorted, visibleCount]);
    const number = new Intl.NumberFormat(i18n.resolvedLanguage, {maximumFractionDigits: 2});
    const format = (value: unknown) => isFiniteValue(value) ? number.format(value) : tr('unavailable');
    const formatQuantity = (value: unknown) => isFiniteValue(value)
        ? formatHistoryQuantity(value, i18n.resolvedLanguage ?? i18n.language, key => tr(`numberUnits.${key}`)) : tr('unavailable');
    const dateFormat = useMemo(() => stockDateWithWeekday(i18n.resolvedLanguage), [i18n.resolvedLanguage]);
    const previousByDay = new Map(sorted.map((row, index) => [row.day, sorted[index - 1]]));
    const summaryPeriods = INVESTOR_SUMMARY_PERIODS.filter(value => value <= period && value <= sorted.length);
    const headers = ['aggregatePeriod', 'investor', 'netVolume', 'netAmount', 'periodAverage'].map(key => tr(key));
    const summary = summaryPeriods.map(days => {
        const periodRows = sorted.slice(-days);
        return {
            days, startDate: periodRows[0].day, endDate: periodRows[days - 1].day,
            label: tr('summaryDays', {count: days}),
            entries: summaryGroups.map(group => {
                const stats = investorPeriodStats(periodRows, group);
                return {group, investor: tr(`groups.${group}`), stats,
                    volume: formatQuantity(stats.netVolume), amount: formatQuantity(stats.netAmount), average: format(stats.averagePrice)};
            }),
        };
    });
    const summaryText = JSON.stringify(summary.map(({days, startDate, endDate, entries}) => ({
        days, startDate, endDate,
        investors: entries.map(({group, investor, stats}) => ({group, investor, ...stats})),
    })), null, 2);
    const direction = (value: number | null) => value === null || value === 0 ? undefined : value > 0 ? 'up' : 'down';
    return <section className={`stock-history${hasInvestors ? '' : ' stock-history-prices-only'}`} aria-label={tr('tab')} data-market={market}>

        {!!groups.length && <section className="stock-history-summary" aria-label={tr('statistics')}>
            <div className="stock-history-controls"><div className="stock-history-summary-title">
                    <h2>{tr('statistics')}</h2>
                    {!!summaryGroups.length && !!summary.length && <CopyIconButton className="stock-summary-copy" text={summaryText}/>}
                </div>
                <div className="stock-history-summary-filters">
            <label className="stock-history-period-picker"><span>{tr('period')}</span><CustomSelect portal value={String(period)} options={HISTORY_PERIODS.map(value => ({value: String(value), label: tr('days', {count: value})}))}
                ariaLabel={tr('period')} onChange={value => updatePreferences({...preferences, period: Number(value)})}/></label>
                <CustomSelect portal value="" selectedValues={investors === 'all' ? ['all', ...INVESTOR_GROUPS] : investors}
                    closeOnSelect={false} ariaLabel={tr('investor')} options={[
                        {value: 'all', label: tr('allInvestors')},
                        ...INVESTOR_GROUPS.map(group => ({value: group, label: tr(`groups.${group}`)})),
                    ]} renderTrigger={() => <span className="custom-select-trigger-label">{investors === 'all'
                        ? tr('allInvestors') : investors.length ? investors.map(group => tr(`groups.${group}`)).join(', ') : tr('investor')}</span>}
                    onChange={value => {
                        if (value === 'all') {
                            updatePreferences({...preferences, investors: investors === 'all' ? [] : 'all'});
                            return;
                        }
                        const selected = investors === 'all' ? INVESTOR_GROUPS : investors;
                        const next = INVESTOR_GROUPS.filter(group => group === value ? !selected.includes(group) : selected.includes(group));
                        updatePreferences({...preferences, investors: next.length === INVESTOR_GROUPS.length ? 'all' : next});
                    }}/>
                </div>
            </div>
            {!summaryGroups.length && <p>{tr('noData')}</p>}
            <div className="stock-investor-summary-scroll" tabIndex={0} role="region" aria-label={tr('statistics')}>
                <table className="stock-investor-summary-table">
                    <thead><tr>{headers.map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
                    {summary.map(({days, label, entries}, periodIndex) => <tbody key={days} data-alternate={periodIndex % 2 === 0}>
                        {entries.map(({group, investor, stats, volume, amount, average}, index) => <tr key={group}>
                            {index === 0 && <th scope="rowgroup" rowSpan={entries.length} className="stock-investor-summary-period">{label}</th>}
                            <th scope="row">{investor}</th>
                            <td data-direction={direction(stats.netVolume)}>{volume}</td>
                            <td data-direction={direction(stats.netAmount)}>{amount}</td>
                            <td data-direction={direction(stats.averagePrice)}>{average}</td>
                        </tr>)}
                    </tbody>)}
                </table>
            </div>
        </section>}
        {hasInvestors && <div className="stock-history-controls stock-history-daily-controls">
            <div className="stock-history-display-option"><span>{tr('closeOnly')}</span><ToggleSwitch checked={closeOnly} label={tr('closeOnly')} onChange={setCloseOnly}/></div>
        </div>}
        <div className="stock-history-table-scroll" onScroll={event => {
            const container = event.currentTarget;
            if (container.scrollTop + container.clientHeight >= container.scrollHeight - SCROLL_LOAD_THRESHOLD) {
                setVisibleCount(count => Math.min(sorted.length, count + HISTORY_PAGE_SIZE));
            }
        }} tabIndex={0} role="region" aria-label={tr('daily')}>
            <table className="stock-history-table" aria-label={tr('daily')}><thead><tr>
                <th scope="col">{t('stockAnalysis.day')}</th>{priceFields.map(field => <th scope="col" key={field}>{hasInvestors && !(separateTradingValue && field === 'volume') ? <span className="stock-history-pair"><span>{t(`stockAnalysis.${field}`)}</span><span>{tr(field === 'volume' ? 'tradingValue' : 'changePercent')}</span></span> : field === 'changePercent' ? tr('changePercent') : t(`stockAnalysis.${field}`)}</th>)}
                {separateTradingValue && <th scope="col">{tr('tradingValue')}</th>}
                {hasMarketCap && <th scope="col">{tr('marketCap')}</th>}
                {groups.map(group => <th scope="col" key={group}><span className="stock-history-pair">
                    <span>{tr('investorNetVolume', {name: tr(`groups.${group}`)})}</span><span>{tr('netAmount')}</span>
                </span></th>)}
                {hasLoanBalance && <th scope="col"><span className="stock-history-pair"><span>{tr('loanBalanceVolume')}</span><span>{tr('loanBalanceAmount')}</span></span></th>}
            </tr></thead><tbody>{visibleRows.map(row => <tr key={row.day}>
                <th scope="row">{dateFormat.format(new Date(row.day))}</th>{priceFields.map(field => {
                    if (row.quoteOnly && ['open', 'high', 'low'].includes(field)) return <td key={field}>{tr('unavailable')}</td>;
                    if (!hasInvestors) {
                        const change = historyChangePercent(row, previousByDay.get(row.day));
                        const value = field === 'changePercent' ? change : row[field];
                        return <td key={field} data-direction={field === 'volume' ? undefined : direction(isFiniteValue(change) ? change : null)}>{field === 'changePercent'
                            ? isFiniteValue(value) ? `${number.format(value)}%` : tr('unavailable')
                            : field === 'volume' ? formatQuantity(value) : format(value)}</td>;
                    }
                    if (field === 'volume' && separateTradingValue) return <td key={field}>{formatQuantity(row.volume)}</td>;
                    if (field === 'volume') return <td key={field}><span className="stock-history-pair"><span>{formatQuantity(row.volume)}</span><span>{formatQuantity(row.tradingValue)}</span></span></td>;
                    if (field === 'changePercent') return null;
                    const change = historyChangePercent(row, previousByDay.get(row.day), field);
                    return <td key={field} data-direction={direction(change)}><span className="stock-history-pair"><span>{format(row[field])}</span><span>{change === null ? tr('unavailable') : `${number.format(change)}%`}</span></span></td>;
                })}
                {separateTradingValue && <td>{formatQuantity(row.tradingValue)}</td>}
                {hasMarketCap && <td>{formatQuantity(row.marketCap)}</td>}

                {groups.map(group => <td key={group}><span className="stock-history-pair">
                    {(['netVolume', 'netAmount'] as const).map(field => {
                        const value = tradeValue(row.investors?.[group], field);
                        return <span key={field} data-direction={value !== null && value !== 0 ? value > 0 ? 'up' : 'down' : undefined}>{formatQuantity(value)}</span>;
                    })}
                </span></td>)}
                {hasLoanBalance && <td><span className="stock-history-pair">
                    <span>{formatQuantity(row.loanBalanceVolume)}{isFiniteValue(row.loanBalanceVolume) && isFiniteValue(row.sharesOutstanding) && row.sharesOutstanding > 0
                        ? ` (${number.format(row.loanBalanceVolume / row.sharesOutstanding * 100)}%)` : ''}</span>
                    <span>{formatQuantity(row.loanBalanceAmount)}</span>
                </span></td>}
            </tr>)}</tbody></table>
        </div>
    </section>;
}
