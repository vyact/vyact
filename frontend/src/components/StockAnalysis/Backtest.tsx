import {memo, useEffect, useRef, useState} from 'react';
import {ClockAlert, CircleAlert} from 'lucide-react';
import BacktestConditionDialog from './BacktestConditionDialog';
import {conditionLabel, fetchConditions, loadCondition, type SavedCondition, defaultBacktest, runBacktest, type BacktestQuery, type BacktestQuarter} from '../../services/backtest';
import {SELL_TAX} from '../../services/manualTrade';
import {TREND_MARKETS} from '../../services/investorTrends';
import CustomSelect from '../CustomSelect/CustomSelect';
import ToggleSwitch from '../common/ToggleSwitch/ToggleSwitch';
import AmountInput from '../CalcStudio/AmountInput';
import {TradeAmountButtons} from './TradeFormFields';
import BacktestHelp from './BacktestHelp';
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
    const [conditions, setConditions] = useState<SavedCondition[]>();
    const [selected, setSelected] = useState('');
    const [editor, setEditor] = useState<'new' | 'edit'>();
    const current = conditions?.find(c => String(c.id) === selected);
    const [failed, setFailed] = useState(false);
    const [revision, reload] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        fetchConditions(controller.signal).then(rows => {
            if (!controller.signal.aborted) setConditions(rows);
        }).catch(() => {if (!controller.signal.aborted) setFailed(true);});
        return () => controller.abort();
    }, [revision]);
    const choose = (id: string) => {
        if (id === selected || !id) {
            setSelected('');
            return;
        }
        const row = conditions?.find(c => String(c.id) === id);
        if (!row) return;
        try {
            set(loadCondition(row, q.slippage));
            setSelected(id);
            setFailed(false);
        } catch { setFailed(true); }
    };
    const update = (patch: Partial<BacktestQuery>) => set(prev => ({...prev, ...patch}));
    const caption = (key: keyof BacktestQuery, label: string) =>
        ['startYear', 'startQuarter', 'pickQuarter', 'market', 'mcValue'].includes(key)
            ? label : <BacktestHelp label={label} help={tr('help.' + key)}/>;
    const select = (key: keyof BacktestQuery, values: string[], label = tr(key), render: (v: string) => string = String) =>
        <div className="trend-filter"><span>{caption(key, label)}</span>
            <CustomSelect portal ariaLabel={label} value={String(q[key])}
                options={values.map(value => ({value, label: render(value)}))}
                onChange={value => update({[key]: typeof q[key] === 'number' ? Number(value) : value})}/>
        </div>;
    const number = (key: keyof BacktestQuery, min: number, max: number, label = tr(key), step = 1) =>
        <div className="trend-filter"><span>{caption(key, label)}</span><input aria-label={label} type="number" required min={min} max={max} step={step}
            value={Number.isFinite(q[key]) ? String(q[key]) : ''}
            onChange={e => update({[key]: e.target.valueAsNumber})}/></div>;
    const amount = (key: 'minTradingValue' | 'investAmt' | 'maxAmtPerStock', label = tr(key)) => {
        const max = key === 'minTradingValue' ? 2147483647 : Number.MAX_SAFE_INTEGER;
        const min = key === 'minTradingValue' ? 0 : 10000000;
        const change = (value: number) => update({[key]: value});
        return <div className="trend-filter bt-amount">
            <span>{caption(key, label)}</span>
            <div className="bt-amount-controls">
                <AmountInput aria-label={label} required={min > 0} value={q[key] ? String(q[key]) : ''}
                    placeholder="0" onChange={text => {
                        if (/^\d*$/.test(text) && Number(text) <= max) change(Number(text));
                    }}/>
                <TradeAmountButtons budget={q[key]} disabled={false} steps={[100_000_000, 10_000_000]}
                    max={max} resetValue={min} onChange={change}/>
            </div>
            {q[key] < min && <small role="alert">≥ {min.toLocaleString()} KRW</small>}
        </div>;
    };
    const disabled = pending || !q.filter1.length || q.investAmt < 10000000 || q.maxAmtPerStock < 10000000;
    const percent = (key: 'slippage' | 'maxProfitRate' | 'turnoverLimitRate', values: number[]) =>
        select(key, [...new Set([...values, q[key]])].sort((a,b) => a - b).map(String), tr(key), value => value + '%');
    const quarter = (v: string) => v + 'Q';
    const options = filters.map(value => ({value, label: ['OPR','GPR','OGR'].includes(value) ? tr(value) : value, shortLabel: value}));
    return <>
    {editor && <BacktestConditionDialog query={q} rows={conditions ?? []} current={editor === 'edit' ? current : undefined}
        close={() => setEditor(undefined)} saved={(rows, id) => {
            setConditions(rows);
            setSelected(id);
            setEditor(undefined);
        }}/>}
    <form className="trade-form trade-card" onSubmit={event => {
        event.preventDefault();
        if (disabled) return;
        submit(q, false);
    }}>
        <div className="bt-grid bt-period">
            {select('startYear', years)}
            {select('startQuarter', periods, tr('startQuarter'), quarter)}
            {select('pickQuarter', periods, tr('pickQuarter'), quarter)}
            {select('market', TREND_MARKETS, t('stockAnalysis.market'), v => v === 'ALL' ? t('stockAnalysis.allStocks') : v)}
            {select('mc', ['BOTTOM','TOP'], t('stockAnalysis.ranking.MCAP'), tr)}
            {number('mcValue', 0.01, 100, tr('marketCapPer'), 0.01)}
            {select('tradeTimingPoint', ['OP','CP','HP','LP','AVG','WORST','BEST'], tr('buySellPoint'), tr)}
            {number('adjustedBuyDays', 0, 15, tr('buyDays'))}
            {number('adjustedSellDays', -15, [45,45,90,15][q.pickQuarter - 1], tr('sellDays'))}
        </div>
        <div className="bt-grid bt-limits">
            <div className="trend-filter"><span>{caption('filter1', tr('filter1'))}</span>
                <TradeMultiSelect label={tr('filter1')} placeholder={tr('filter1')} options={options} ids={q.filter1}
                    onChange={filter1 => update({filter1})}/>
            </div>
            {number('finalInvestedStockCount', 1, 100, tr('totalStockCnt'))}
            {amount('minTradingValue')}
            {amount('investAmt')}
            {amount('maxAmtPerStock', tr('maxBuyPerStock'))}
        </div>
        <div className="bt-grid bt-actions">
            {percent('slippage', [-1.5,-1,-0.5,0,0.5,1,1.5])}
            {percent('maxProfitRate', [80,85,...Array.from({length: 16}, (_,i) => 90+i),110])}
            {percent('turnoverLimitRate', [0,5,10,15,20,25,30,100])}
            <div className="bt-fixed">{caption('sameInvestAmt', tr('sameInvestAmt'))}
                <ToggleSwitch label={tr('sameInvestAmt')} checked={q.sameInvestAmt} onChange={sameInvestAmt => update({sameInvestAmt})}/>
            </div>
            <div className="trend-filter bt-conditions">
                <span className="bt-load">{tr('loadCondition')}
                    <span><BacktestHelp iconOnly label={tr('execCondition')} help={tr('help.execCondition')}/>
                        <button type="button" disabled={disabled} onClick={e => {
                            if (e.currentTarget.form?.reportValidity()) submit(q, true);
                        }}>{tr('execCondition')}</button>
                    </span>
                </span>
                <CustomSelect portal searchable clearable onClear={() => choose('')} ariaLabel={tr('loadCondition')} value={selected}
                    disabled={!conditions?.length} placeholder={conditions?.length === 0 ? tr('noConditions') : tr('chooseCondition')}
                    options={(conditions ?? []).map(c => ({value: String(c.id),
                        label: conditionLabel(c, tr('useStrategyDefault'))}))}
                    onChange={choose}/>
            </div>
            <div className="bt-commands">
                <small>{tr('txTax')} {SELL_TAX}%</small>
                <div>
                    <button type="button" className="modal-action-cancel" disabled={disabled || !conditions}
                        onClick={e => {if (e.currentTarget.form?.reportValidity()) setEditor('new');}}>{t('common:save')}</button>
                    {current && <button type="button" className="modal-action-cancel" disabled={disabled}
                        onClick={e => {if (e.currentTarget.form?.reportValidity()) setEditor('edit');}}>{tr('edit')}</button>}
                    <button type="button" className="modal-action-cancel" onClick={() => {set(defaultBacktest); setSelected('');}}>{t('stockAnalysis.ranking.reset')}</button>
                    <button className="modal-action-submit" disabled={disabled} aria-label={tr('run')}>{tr('execute')}</button>
                </div>
            </div>
        </div>
        {failed && <div className="trade-line" role="alert">{tr('loadCondition')} · {t('stockAnalysis.connection.failed')}
            <button type="button" className="modal-action-cancel" onClick={() => {setFailed(false); reload(n => n + 1);}}>{t('stockAnalysis.retry')}</button>
        </div>}
    </form></>;
}

function Backtest({onStocks}: {onStocks?: (stocks: {symbol: string; name: string}[]) => void}) {
    const {t} = useTradeLabels();
    const title = t('stockAnalysis.backtest.backTest');
    const request = useRef<AbortController | null>(null);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const [result, setResult] = useState<{query: BacktestQuery; rows: BacktestQuarter[]; defaults: boolean}>();
    useEffect(() => {
        if (!onStocks) return;
        onStocks(result?.rows.flatMap(row => row.finalItems.map(item => ({
            symbol: item.stocksNo, name: item.stocksName,
        }))) ?? []);
        return () => onStocks([]);
    }, [result, onStocks]);
    useEffect(() => () => request.current?.abort(), []);
    async function submit(query: BacktestQuery, defaults: boolean, refresh?: string) {
        request.current?.abort();
        const controller = new AbortController();
        request.current = controller;
        setPending(true);
        setError('');
        if (!refresh) setResult(undefined);
        try {
            const rows = await runBacktest(query, defaults, controller.signal, refresh);
            if (!controller.signal.aborted) setResult({query, rows, defaults});
        } catch (e) {
            if (controller.signal.aborted) return;
            const status = e instanceof Error ? e.message : '';
            setError(status === '408' || status === '504' ? 'timeout'
                : status === '401' ? 'auth' : status === '409' ? 'settings' : 'failed');
        } finally {
            if (!controller.signal.aborted) setPending(false);
        }
    }
    return <section className="manual-trade trade-stack stock-market-colors backtest" data-market="KR">
        <h2><BacktestIcon size={18}/>{title}</h2>
        <div className="trade-scroll trade-stack">
            <BacktestForm pending={pending} submit={submit}/>
            {pending && <StockLoadingIndicator title={title} iconOnly/>}
            {error && <div className="bt-error" role="alert">
                {error === 'timeout' ? <ClockAlert size={24} aria-hidden/> : <CircleAlert size={24} aria-hidden/>}
                {error === 'timeout' ? <>
                    <strong>{t('stockAnalysis.backtest.timeoutTitle')}</strong>
                    <span>{t('stockAnalysis.backtest.timeoutHint')}</span>
                </> : <strong>{t('stockAnalysis.connection.' + error)}</strong>}
            </div>}
            {result && (result.rows.length ? <BacktestResults {...result} pending={pending}
                refresh={scope => submit(result.query, result.defaults, scope)}/> : <p>{t('stockAnalysis.backtest.noResult')}</p>)}
        </div>
    </section>;
}

export default memo(Backtest);
