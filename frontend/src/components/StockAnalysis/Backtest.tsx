import {useEffect, useRef, useState} from 'react';
import {defaultBacktest, runBacktest, type BacktestQuery, type BacktestQuarter} from '../../services/backtest';
import {TREND_MARKETS} from '../../services/investorTrends';
import CustomSelect from '../CustomSelect/CustomSelect';
import ToggleSwitch from '../common/ToggleSwitch/ToggleSwitch';
import TradeMultiSelect from './TradeMultiSelect';
import {BacktestIcon} from './stockMenuIcons';
import StockLoadingIndicator from './StockLoadingIndicator';
import {useTradeLabels} from './useTradeLabels';
import BacktestResults from './BacktestResults';
import './Backtest.css';

const years = Array.from({length: new Date().getFullYear() - 2018}, (_, i) => String(2019 + i));
const periods = ['1', '2', '3', '4'];
const filters = ['GPA', 'ROE', 'OOE', 'OPR', 'GPR', 'OGR', 'PBR', 'PER'];

function BacktestForm({pending, submit}: {pending: boolean; submit: (query: BacktestQuery, defaults: boolean) => void}) {
    const {t} = useTradeLabels();
    const tr = (key: string) => t('stockAnalysis.backtest.' + key);
    const [q, set] = useState(defaultBacktest);
    const update = (patch: Partial<BacktestQuery>) => set(prev => ({...prev, ...patch}));
    const select = (key: keyof BacktestQuery, values: string[], label = tr(key), render: (v: string) => string = String) =>
        <div className="trend-filter"><span>{label}</span>
            <CustomSelect portal ariaLabel={label} value={String(q[key])}
                options={values.map(value => ({value, label: render(value)}))}
                onChange={value => update({[key]: typeof q[key] === 'number' ? Number(value) : value})}/>
        </div>;
    const number = (key: keyof BacktestQuery, min: number, max: number, label = tr(key), step = 1) =>
        <label>{label}<input type="number" required min={min} max={max} step={step}
            value={Number.isFinite(q[key]) ? String(q[key]) : ''}
            onChange={e => update({[key]: e.target.valueAsNumber})}/></label>;
    const quarter = (v: string) => v + 'Q';
    const options = filters.map(value => ({value, label: ['OPR','GPR','OGR'].includes(value) ? tr(value) : value, shortLabel: value}));
    return <form className="trade-form trade-card" onSubmit={event => {
        event.preventDefault();
        const button = (event.nativeEvent as SubmitEvent).submitter;
        submit(q, button?.getAttribute('value') === 'defaults');
    }}>
        <div className="bt-grid">
            {select('startYear', years)}
            {select('startQuarter', periods, tr('startQuarter'), quarter)}
            {select('pickQuarter', periods, tr('pickQuarter'), quarter)}
            {select('market', TREND_MARKETS, t('stockAnalysis.market'), v => v === 'ALL' ? t('stockAnalysis.allStocks') : v)}
            {select('mc', ['BOTTOM','TOP'], t('stockAnalysis.ranking.MCAP'), tr)}
            {number('mcValue', 0.01, 100, tr('marketCapPer'), 0.01)}
            {select('tradeTimingPoint', ['OP','CP','HP','LP','AVG','WORST','BEST'], tr('buySellPoint'), tr)}
            {number('adjustedBuyDays', 0, 15, tr('buyDays'))}
            {number('adjustedSellDays', -15, [45,45,90,15][q.pickQuarter - 1], tr('sellDays'))}
            <div className="trend-filter"><span>{tr('filter1')}</span>
                <TradeMultiSelect label={tr('filter1')} placeholder={tr('filter1')} options={options} ids={q.filter1}
                    onChange={filter1 => update({filter1})}/>
            </div>
            {number('finalInvestedStockCount', 1, 100, tr('totalStockCnt'))}
            {number('minTradingValue', 0, 2147483647)}
            {number('investAmt', 10000000, Number.MAX_SAFE_INTEGER)}
            {number('maxAmtPerStock', 10000000, Number.MAX_SAFE_INTEGER, tr('maxBuyPerStock'))}
            {number('slippage', 0, 99.99, tr('slippage') + ' (%)', 0.01)}
            {number('maxProfitRate', 0.01, 100000, tr('maxProfitRate') + ' (%)', 0.01)}
            {number('turnoverLimitRate', 0, 100, tr('turnoverLimitRate') + ' (%)')}
        </div>
        <div className="trend-controls">
            <span>{tr(q.sameInvestAmt ? 'simpleInterest' : 'compoundInterest')}
                <ToggleSwitch label={tr('sameInvestAmt')} checked={q.sameInvestAmt} onChange={sameInvestAmt => update({sameInvestAmt})}/>
            </span>
            <button type="button" className="modal-action-cancel" onClick={() => set(defaultBacktest)}>{t('stockAnalysis.ranking.reset')}</button>
            <button className="modal-action-submit" disabled={pending || !q.filter1.length}>{tr('run')}</button>
            <button className="modal-action-cancel" value="defaults" disabled={pending || !q.filter1.length}>
                {tr('useStrategyDefault')} · {tr('execCondition')}
            </button>
        </div>
    </form>;
}

export default function Backtest() {
    const {t} = useTradeLabels();
    const title = t('stockAnalysis.backtest.backTest');
    const request = useRef<AbortController | null>(null);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const [result, setResult] = useState<{query: BacktestQuery; rows: BacktestQuarter[]; defaults: boolean}>();
    useEffect(() => () => request.current?.abort(), []);
    async function submit(query: BacktestQuery, defaults: boolean) {
        request.current?.abort();
        const controller = new AbortController();
        request.current = controller;
        setPending(true);
        setError('');
        setResult(undefined);
        try {
            const rows = await runBacktest(query, defaults, controller.signal);
            if (!controller.signal.aborted) setResult({query, rows, defaults});
        } catch (e) {
            if (!controller.signal.aborted) setError(e instanceof Error && e.message === '401' ? 'auth'
                : e instanceof Error && e.message === '409' ? 'settings' : 'failed');
        } finally {
            if (!controller.signal.aborted) setPending(false);
        }
    }
    return <section className="manual-trade trade-stack stock-market-colors backtest" data-market="KR">
        <h2><BacktestIcon size={18}/>{title}</h2>
        <div className="trade-scroll trade-stack">
            <BacktestForm pending={pending} submit={submit}/>
            {pending && <StockLoadingIndicator title={title} iconOnly/>}
            {error && <p role="alert">{t('stockAnalysis.connection.' + error)}</p>}
            {result && (result.rows.length ? <BacktestResults {...result}/> : <p>{t('stockAnalysis.backtest.noResult')}</p>)}
        </div>
    </section>;
}
