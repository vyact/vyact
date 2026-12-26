import {useState} from 'react';
import {useBacktestValues} from './BacktestValues';
import {openingChange, type calculateBacktest, type BacktestQuery} from '../../services/backtest';
import BacktestHelp from './BacktestHelp';
import {useTradeLabels} from './useTradeLabels';

type Summary = ReturnType<typeof calculateBacktest>;
const pct = (n: number, total: number) => total ? (100 * n / total).toFixed(2) + '%' : '–';
const direction = (value: number) => value > 0 ? 'up' : value < 0 ? 'down' : undefined;

export default function BacktestSummary({result, query, select, active, cacheButton}: {
    cacheButton: React.ReactNode;
    result: Summary; query: BacktestQuery; select: (q: string[]) => void; active: string[];
}) {
    const {t, format} = useTradeLabels();
    const {amount} = useBacktestValues();
    const tr = (key: string) => t('stockAnalysis.backtest.' + key);
    const [full, setFull] = useState(false);
    const {quarters, assets, average, fees} = result;
    const count = quarters.length;
    const stocks = quarters.flatMap(q => q.positions);
    const opening = openingChange(stocks.map(s => s.item));
    const gain = assets - query.investAmt;
    const money = (value: number) => <button type="button" className="bt-money" aria-label={format(value) + ' KRW'}
        onClick={() => setFull(!full)}>{full ? format(value) : amount(value)}</button>;
    const returns = quarters.map(q => q.cost ? Math.round(q.gain / q.cost * 10000) / 100 : 0);
    const moving = returns.filter(r => r !== 0).length;
    const breakdown = (up: boolean) => {
        const rates = returns.filter(r => up ? r > 0 : r < 0);
        const extreme = (max: boolean) => (max === up ? Math.max(...rates) : Math.min(...rates)).toFixed(2) + '%';
        return <div className="bt-breakdown" data-direction={up ? 'up' : 'down'}>
            <b>{tr(up ? 'upQuarter' : 'downQuarter')} {rates.length} ({pct(rates.length, moving)})</b>
            {!!rates.length && <span>{tr('max')} {extreme(true)} · {tr('min')} {extreme(false)} · {tr('avg')} {(rates.reduce((n,r) => n + r, 0) / rates.length).toFixed(2)}%</span>}
        </div>;
    };
    const stockCount = (label: string, n: number, color: string) =>
        <span>{tr(label)} <b data-direction={color}>{n} ({pct(n, stocks.length)})</b></span>;
    return <div className="bt-stats">
        <div>
            <div className="trade-line"><strong>{tr('totalQuarter')} {count}</strong>{cacheButton}
                {count >= 4 && <small>{Math.floor(count / 4)}{tr('year')} {count % 4 ? count % 4 + tr('quarterCol') : ''}</small>}
            </div>
            <div className="trade-line">
                {['1','2','3','4'].map(q => {
                    const group = quarters.filter(r => String(r.row.quarter) === q);
                    const pressed = active.length === 1 && active[0] === q;
                    return <button key={q} type="button" className="bt-q" aria-pressed={pressed} onClick={() => select(pressed ? [] : [q])}>
                        {q}Q <b data-direction="up">{group.filter(r => r.gain > 0).length}</b> / <b data-direction="down">{group.filter(r => r.gain < 0).length}</b>
                    </button>;
                })}
            </div>
            {breakdown(true)}{breakdown(false)}
        </div>
        <div>
            <b>{tr(query.sameInvestAmt ? 'simpleInterest' : 'compoundInterest')}</b>
            <div className="trade-line">
                <span>{tr('item')} {stocks.length}</span>
                {stockCount('maxProfitCnt', stocks.filter(s => s.hit).length, 'up')}
                {stockCount('upCnt', stocks.filter(s => s.gain > 0).length, 'up')}
                {stockCount('downCnt', stocks.filter(s => s.gain < 0).length, 'down')}
            </div>
            <div className="trade-line">
                <span>{tr('principal')} {money(query.investAmt)}</span>
                <span>{tr('profitPrice')} <b data-direction={direction(gain)}>{money(gain)}</b></span>
                <span><BacktestHelp label={tr('tax')} help={tr('taxHelp')}/> {money(fees)}</span>
                {opening && <span><BacktestHelp label={tr('overnightFrate')} help={tr('gapHelp')}/> {opening.rate}% / {opening.deviation.toFixed(2)}%</span>}
            </div>
            <div className="trade-line"><strong>{tr('totalAsset')} <span data-direction={direction(gain)}>{money(assets)} ({pct(gain, query.investAmt)})</span></strong>
                <span>{tr('avgQuarterProfit')} <b data-direction={direction(average ?? 0)}>{average == null ? '–' : average.toFixed(3) + '%'}</b></span>
            </div>
        </div>
    </div>;
}
