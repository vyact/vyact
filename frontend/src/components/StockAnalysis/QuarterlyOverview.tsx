import {useState} from 'react';
import CustomSelect from '../CustomSelect/CustomSelect';
import {ChevronRight} from 'lucide-react';
import {quarterLabel, type QuarterlySchedule, type Rule, buys, orderTypes, quarterlyConditions, quarterlySells, quarterlyTotals, sellPayload, validStopLoss,
    type Strategy, type groupPositions} from '../../services/manualTrade';
import {TradeAmount, RuleEditor} from './TradeFormFields';
import {TradeHelp} from './TradeStockDetails';
import {useTradeLabels} from './useTradeLabels';

type Rows = ReturnType<typeof groupPositions>['all'];
type Request = (change: {title: string; details: string[]; path: 'conditions' | 'additional-buy'; body: unknown}) => void;

function QuarterlyTotals({rows}: {rows: Rows}) {
    const {tr, format, profit} = useTradeLabels();
    const totals = quarterlyTotals(rows);
    const comparison = (field: 'openBuy' | 'openSell', actual: number) => {
        const reference = totals[field];
        const [price, base] = field === 'openBuy' ? [reference, actual] : [actual, reference];
        return <small><TradeHelp field={field}/> <span data-direction={price > base ? 'up' : price < base ? 'down' : undefined}>
            {format(reference)} {base > 0 && '(' + format(Number(((price / base - 1) * 100).toFixed(2))) + '%)'}
        </span></small>;
    };
    return <div className="trade-card quarterly-totals">
        <div><span>{tr('totalAssignP')}</span><b>{format(totals.assigned)}</b></div>
        <div><span>{tr('totalBought')}</span><b>{format(totals.bought)}</b>{comparison('openBuy', totals.bought)}</div>
        <div><span>{tr('totalSold')}</span><b>{format(totals.sold)}</b>{comparison('openSell', totals.sold)}</div>
        <div><span>{tr('totalProfit')}</span>{profit(totals.profit, totals.bought)}</div>
        <footer className="trade-line">
            <span>{tr('totalStocks')} <b>{format(rows.length)}</b></span>
            <span>{tr('buyComplete')} <b>{format(totals.boughtCount)}</b></span>
            <span>{tr('sellComplete')} <b>{format(totals.soldCount)}</b></span>
            <b data-direction="up">↑ {format(totals.up)}</b>
            <b data-direction="down">↓ {format(totals.down)}</b>
            <span>{tr('fee')} <b>{format(totals.fee)}</b></span>
        </footer>
    </div>;
}

export default function QuarterlyOverview({schedules = [], strategy, rows, identity, request, saving}: {
    schedules?: QuarterlySchedule[]; strategy: Strategy; rows: Rows; identity: string[]; request: Request; saving: boolean;
}) {
    const {tr, t, format, name} = useTradeLabels();
    const [amount, setAmount] = useState(0);
    const [form, setForm] = useState(() => quarterlyConditions(strategy));
    const eligible = strategy.positions.filter(row => row.status === 'RUNNING' && row.endBuyDate && !row.startSellDate);
    const target = {psId: strategy.psId, brokerageApiId: strategy.brokerageApiId};
    const editable = strategy.status === 'REGISTER' && form &&
        form.buyConditions.every(rule => buys.includes(rule.type)) && form.sellConditions.every(rule => quarterlySells.includes(rule.type));
    const valid = form && form.quarter && form.buyDate && form.sellDate >= form.buyDate && form.itemCnt > 0 && form.minTradingValue >= 100000000 &&
        form.minTradingValue <= 2147483647 && form.maxBudget > 0 && form.maxStockBudget > 0 && form.buyConditions.length > 0 &&
        form.buyConditions.every(rule => !buys.slice(2).includes(rule.type) || (orderTypes.includes(rule.subValue1) && Number(rule.subValue2) > 0)) &&
        form.sellConditions.every(rule => rule.type === 'STOP_LOSS' ? validStopLoss(rule) : Number(rule.subValue1) > 0);
    const metrics = form ? [
        quarterLabel(form) + ' · ' + form.buyDate + ' → ' + form.sellDate,
        ...([['minTradingValue', 'minTradingValue'], ['totalStocks', 'itemCnt'], ['budget', 'maxBudget'], ['perStock', 'maxStockBudget']] as const)
            .map(([label, field]) => tr(label) + ' ' + format(form[field])),
        tr('turnoverLimit') + ' ' + format(strategy.turnoverLimitRate) + '%',
    ] : [];
    const ruleText = (rule: Rule) => {
        const type = rule.type;
        const label = [...buys, ...quarterlySells].includes(type) ? tr(type) : type;
        if (type === 'STOP_LOSS') return label + ' ' + rule.subValue2 + (rule.subValue1 === 'RATE' ? '%' : ' KRW');
        if (rule.subValue1 && orderTypes.includes(rule.subValue1)) {
            return [label, tr(rule.subValue1), tr('orderGap'), rule.subValue2].join(' · ');
        }
        return label + (rule.subValue1 ? ' ' + rule.subValue1 + '%' : '');
    };
    const rules = form ? [
        {side: 'buy', label: tr('buyCondition'), lines: form.buyConditions.map(ruleText)},
        {side: 'sell', label: tr('sellCondition'), lines: form.sellConditions.map(ruleText)},
    ] : [];
    const options = form ? [form, ...schedules.filter(item => item.quarter !== form.quarter)] : [];
    return <>
        <details className="trade-editor" open={strategy.status === 'REGISTER'}>
            <summary><ChevronRight size={16}/>{tr('tradeConditions')}</summary>
            {!form ? <p>{t('stockAnalysis.radarNoResults')}</p> : !editable ?
                <div className="trade-form">
                    <div className="quarterly-readonly">{metrics.map(line => <span key={line}>{line}</span>)}</div>
                    <div className="trade-columns">{rules.map(({side, label, lines}) =>
                        <div className="trade-rules" key={side} data-side={side}>
                            <strong>{label}</strong>
                            {lines.length ? lines.map(line => <span key={line}>{line}</span>) : '–'}
                        </div>)}</div>
                </div> :
                <form className="trade-form" onSubmit={event => {
                    event.preventDefault();
                    if (valid) request({path: 'conditions', title: tr('tradeConditions'), details: [...identity, ...metrics, ...rules.flatMap(group => [group.label, ...group.lines])],
                        body: {...target, ...form, sellConditions: form.sellConditions.map(sellPayload)}});
                }}>
                    <div className="trade-line trade-fields">
                        <div className="trade-date">{tr('schedule')}
                            <CustomSelect portal value={String(form.quarter)} ariaLabel={tr('schedule')}
                                options={options.map(item => ({value: String(item.quarter), label: quarterLabel(item) + ' · ' + item.buyDate + ' → ' + item.sellDate}))}
                                onChange={value => {
                                    const schedule = schedules.find(item => String(item.quarter) === value);
                                    if (schedule) setForm({...form, ...schedule});
                                }}/>
                        </div>
                        {(['buyDate', 'sellDate'] as const).map(key => <label key={key}>{tr(key === 'buyDate' ? 'buyDay' : 'sellDay')}
                            <input type="date" required value={form[key]} onChange={e => setForm({...form, [key]: e.target.value})}/></label>)}
                        <label>{tr('totalStocks')}<input type="number" min={1} required value={form.itemCnt || ''}
                            onChange={e => setForm({...form, itemCnt: Number(e.target.value)})}/></label>
                        <span>{tr('turnoverLimit')} {format(strategy.turnoverLimitRate)}%</span>
                    </div>
                    <div className="trade-line trade-fields">
                        {([['minTradingValue', 'minTradingValue'], ['budget', 'maxBudget'], ['perStock', 'maxStockBudget']] as const)
                            .map(([label, field]) => <TradeAmount key={field} label={tr(label)} budget={form[field]}
                                steps={[100000000, 10000000]} onChange={value => setForm({...form, [field]: value})}/>)}
                    </div>
                    <div className="trade-columns">
                        <RuleEditor buy rules={form.buyConditions} onChange={rules => setForm({...form, buyConditions: rules.map(normalizeRule)})}/>
                        <RuleEditor buy={false} choices={quarterlySells} rules={form.sellConditions}
                            onChange={rules => setForm({...form, sellConditions: rules.map(normalizeRule)})}/>
                    </div>
                    <div className="trade-line">
                        <button type="button" className="modal-action-cancel" onClick={() => setForm(quarterlyConditions(strategy))}>{t('common:cancel')}</button>
                        <button className="modal-action-submit" disabled={saving || !valid}>{t('common:save')}</button>
                    </div>
                </form>}
        </details>
        {['STOP', 'RUNNING'].includes(strategy.status) && <div className="trade-card trade-form quarterly-add">
            <div className="trade-line trade-fields">
                <TradeHelp field="additionalAmount" iconOnly/>
                <TradeAmount label={tr('additionalAmount')} budget={amount} steps={[1000000, 100000]} onChange={setAmount}/>
                <button type="button" disabled={saving || !amount || !eligible.length} className="modal-action-submit"
                    onClick={() => request({path: 'additional-buy', title: tr('additionalBuy'),
                        details: [...identity, format(amount) + ' KRW', tr('additionalAmountHelp'), ...eligible.map(name)],
                        body: {...target, amount, positionIds: eligible.map(row => row.id)}})}>{tr('additionalBuy')}</button>
            </div>
        </div>}
        <QuarterlyTotals rows={rows}/>
    </>;
}

function normalizeRule(rule: {type: string; subValue1?: string; subValue2?: string}) {
    return {type: rule.type, subValue1: rule.subValue1 ?? '', subValue2: rule.subValue2 ?? ''};
}
