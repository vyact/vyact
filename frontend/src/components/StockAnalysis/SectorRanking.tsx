import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {RefreshCw} from 'lucide-react';
import {investorTrends, type SectorRankRow} from '../../services/investorTrends';
import {sectorIndexSymbol, type SectorWeight} from '../../utils/stockSymbols';
import {formatHistoryQuantity} from './historyNumberFormat';
import {useOpenStockDetail} from './StockDetailContext';
import {SectorRankingIcon} from './stockMenuIcons';
import SectorWeightSelect from './SectorWeightSelect';
import StockDateRange from './StockDateRange';
import StockLoadingIndicator from './StockLoadingIndicator';
import CustomSelect from '../CustomSelect/CustomSelect';
import {periods, rankedSectors, type Metric, type Sort} from './sectorRankingData';
import './SectorRanking.css';

export default function SectorRanking({onMembers}: {onMembers: (id: number) => void}) {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string) => t(`stockAnalysis.${key}`);
    const locale = i18n.resolvedLanguage ?? i18n.language;
    const open = useOpenStockDetail();
    const [weight, setWeight] = useState<SectorWeight>('M');
    const [sort, setSort] = useState<Sort>({key: 'rate1', descending: true});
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
    const rows = rankedSectors(result?.rows ?? [], sort);
    const day = rows[0]?.day;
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
    return <section className="stock-history sector-ranking" data-market="KR">
        <header className="stock-history-heading">
            <h2><SectorRankingIcon size={18}/>{title}</h2>
            <SectorWeightSelect value={weight} onChange={setWeight}/>
            <label>{tr('ranking.by')}<CustomSelect portal ariaLabel={tr('ranking.by')} value={sort.key}
                options={columns.map(([value, label]) => ({value, label}))}
                onChange={key => setSort({key: key as Metric, descending: true})}/></label>
            {day && <StockDateRange start={day} end={day}/>}
            <button type="button" className="modal-action-cancel" disabled={!result} aria-label={tr('refresh')}
                onClick={() => setVersion(v => v + 1)}><RefreshCw size={15}/></button>
        </header>
        {!result ? <StockLoadingIndicator title={title} iconOnly/> : result.error ?
            <p role="alert">{tr('connection.' + result.error)}</p> : !rows.length ? <p>{tr('noPrices')}</p> :
            <div className="stock-history-table-scroll"><table className="stock-history-table" aria-label={title}>
                <thead><tr><th scope="col"># · {tr('ranking.sector')}</th>
                    {columns.map(([key, label]) => <th key={key} scope="col"
                        aria-sort={sort.key !== key ? 'none' : sort.descending ? 'descending' : 'ascending'}>
                        <button type="button" onClick={() => setSort({key, descending: key !== sort.key || !sort.descending})}>
                            {label}{key === sort.key && (sort.descending ? ' ↓' : ' ↑')}
                        </button>
                    </th>)}
                    <th scope="col">{tr('symbols')}</th>
                </tr></thead>
                <tbody>{rows.map((row, index) => {
                    const name = locale.startsWith('ko') ? row.name : row.nameEn || row.name;
                    return <tr key={row.sectorId}>
                        <th scope="row"><button type="button" onClick={() => open({name, symbol: sectorIndexSymbol(row.sectorId, weight)})}>
                            <span>{index + 1}</span>{name}
                        </button></th>
                        {columns.map(([key]) => {
                            const value = row[key];
                            const signedValue = key.startsWith('rate') || key === 'rs200';
                            return <td key={key} data-direction={signedValue && value ? value > 0 ? 'up' : 'down' : undefined}>
                                {format(key, value)}
                            </td>;
                        })}
                        <td><button type="button" aria-label={name + ' · ' + tr('ranking.title')}
                            onClick={() => onMembers(row.sectorId)}>{tr('ranking.title')} →</button></td>
                    </tr>;
                })}</tbody>
            </table></div>}
    </section>;
}
