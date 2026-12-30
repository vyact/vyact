import CopyIconButton from '../common/CopyIconButton/CopyIconButton';
import {useTranslation} from 'react-i18next';
import type {DailyPrice} from '../../services/stockAnalysis';
import {useEffect, useState} from 'react';
import {stockRequest} from '../../services/vyvowStock';
import {sectorHistory} from '../../services/stockAnalysis';
import {isSectorIndex, stockSymbolCode} from '../../utils/stockSymbols';
import {useTradeLabels} from './useTradeLabels';
import './StockMarketColors.css';
import './MonthlyTrend.css';

function frequency(changes: (number | undefined)[]) {
    const valid = changes.filter(value => value !== undefined);
    if (!valid.length) return null;
    const up = valid.filter(value => value > 0).length;
    const rate = up / valid.length * 100;
    return {up, total: valid.length, percent: Number(rate.toFixed(2))};
}

function Frequency({value}: {value: ReturnType<typeof frequency>}) {
    if (!value) return null;
    const {up, total, percent} = value;
    return <small data-majority={Math.sign(2 * up - total)}>{percent}% ({up}/{total})</small>;
}

type PbrSummary = {minPbr?: number; maxPbr?: number; avgPbr?: number};
type MonthlyClose = Pick<DailyPrice, 'day' | 'close'> & PbrSummary & {pbr?: number};

function AnnualPbr({value}: {value?: PbrSummary}) {
    if (!value) return null;
    return <dl className="annual-pbr">
        <dt>Min</dt><dd>{value.minPbr?.toFixed(2) ?? '–'}</dd>
        <dt>Max</dt><dd>{value.maxPbr?.toFixed(2) ?? '–'}</dd>
        <dt>Avg</dt><dd>{value.avgPbr?.toFixed(2) ?? '–'}</dd>
    </dl>;
}

export function useMonthlyTrend(symbol: string | undefined, refresh: number) {
    const [result, setResult] = useState<{symbol: string; refresh: number; rows?: MonthlyClose[]}>();
    useEffect(() => {
        if (!symbol) return;
        const controller = new AbortController();
        const {signal} = controller;
        const path = 'stock/monthly/' + encodeURIComponent(stockSymbolCode(symbol));
        const request = isSectorIndex(symbol) ? sectorHistory(symbol, signal, 'month')
            : stockRequest<MonthlyClose[]>(path, 'GET', signal);
        void request.then(rows => {
            if (!signal.aborted) setResult({symbol, refresh, rows});
        }).catch(() => {
            if (!signal.aborted) setResult({symbol, refresh});
        });
        return () => controller.abort();
    }, [symbol, refresh]);
    return result && result.symbol === symbol && result.refresh === refresh ? result : undefined;
}

export function monthlyTrend(bars: MonthlyClose[], hasBaselineDecember = true) {
    const annualPbr: Record<string, PbrSummary> = {};
    const byMonth = new Map(bars.map(({day, close, pbr, minPbr, maxPbr, avgPbr}, index) => {
        const previous = bars[index - 1]?.close;
        if (minPbr || maxPbr || avgPbr) annualPbr[day.slice(0, 4)] = {minPbr, maxPbr, avgPbr};
        return [day.slice(0, 7), {close, pbr, change: previous > 0 ? (close / previous - 1) * 100 : undefined}];
    }));
    // Vyvow includes the preceding December to calculate January's return.
    const first = bars[0]?.day.slice(0, 7);
    if (hasBaselineDecember && first?.endsWith('-12') && bars.length > 1) {
        byMonth.delete(first);
        delete annualPbr[first.slice(0, 4)];
    }
    const years = [...new Set(Array.from(byMonth.keys(), key => key.slice(0, 4)))].reverse();
    const months = Array.from({length: 12}, (_, i) => String(i + 1).padStart(2, '0'));
    const cell = (year: string, month: string) => byMonth.get(year + '-' + month);
    const yearly = Object.fromEntries(years.map(year => [year, frequency(months.map(month => cell(year, month)?.change))]));
    const monthly = Object.fromEntries(months.map(month => [month, frequency(years.map(year => cell(year, month)?.change))]));
    const prices = Array.from(byMonth, ([month, {close, pbr, change}]) => ({
        month, close, pbr, changePercent: change === undefined ? null : Number(change.toFixed(2)),
    }));
    return {years, months, cell, data: {prices, annualPbr, upFrequency: {yearly, monthly}}};
}

export default function MonthlyTrend({rows, symbol, name}: {rows: MonthlyClose[]; symbol: string; name: string}) {
    const trend = monthlyTrend(rows, !isSectorIndex(symbol));
    const {years, months, cell, data} = trend;
    const {t, format} = useTradeLabels();
    const {i18n} = useTranslation();
    const monthLabel = new Intl.DateTimeFormat(i18n.language, {month: 'short'});
    return <>
        <div className="stock-history-summary-title">
            <strong>{t('stockAnalysis.trade.monthlyTrend')}</strong>
            <CopyIconButton className="stock-summary-copy" text={JSON.stringify({symbol, name, ...data}, null, 2)}/>
        </div>
        <div className="trade-months stock-market-colors" data-market="KR"><table>
        <thead><tr><th>{t('stockAnalysis.interval.month')}{Object.keys(data.annualPbr).length > 0 && ' / PBR'}</th>
            {years.map(year => <th key={year}><div className="trend-year">
                <span>{year}<Frequency value={data.upFrequency.yearly[year]}/></span>
                <AnnualPbr value={data.annualPbr[year]}/>
            </div></th>)}
        </tr></thead>
        <tbody>{months.map(month => <tr key={month}>
            <th scope="row">{monthLabel.format(new Date(2000, Number(month) - 1, 1))}<Frequency value={data.upFrequency.monthly[month]}/></th>
            {years.map(year => {
                const item = cell(year, month);
                const change = item?.change;
                return <td key={year} data-sign={Math.sign(change ?? 0)}>{format(item?.close)}
                    {change !== undefined && ' (' + change.toFixed(2) + '%)'}{item?.pbr != null && ' / ' + item.pbr}</td>;
            })}
        </tr>)}</tbody>
    </table></div></>;
}
