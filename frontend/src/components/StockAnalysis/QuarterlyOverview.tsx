import {useState} from 'react';
import CustomSelect from '../CustomSelect/CustomSelect';
import {useTranslation} from 'react-i18next';
import {ArrowRight, ChevronRight, LockKeyhole} from 'lucide-react';
import StockContextDateInput from './StockContextDateInput';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';
import {balance, type Brokerage, quarterLabel, type QuarterlySchedule, type Rule, buys, orderTypes, quarterlyConditions, quarterlySells, quarterlyTotals, sellPayload, validStopLoss,
    type Strategy, type groupPositions} from '../../services/manualTrade';
import {TradeAmount, RuleEditor} from './TradeFormFields';
import {TradeHelp} from './TradeStockDetails';
import {useTradeLabels} from './useTradeLabels';

type Rows = ReturnType<typeof groupPositions>['all'];
type Request = (change: {title: string; details: string[]; path: `assets/${number}` | 'create' | 'conditions' | 'additional-buy'; body?: unknown}) => void;

export function QuarterlyTotals({rows}: {rows: Rows}) {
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

export function QuarterlyForm({schedules = [], strategy, identity = [], accounts = [], request, saving, onCancel}: {
    schedules?: QuarterlySchedule[]; strategy: Strategy; identity?: string[]; accounts?: Brokerage[];
    request: Request; saving: boolean; onCancel?: () => void;
}) {
    const {tr, t, format} = useTradeLabels();
    const creating = strategy.psId === 0;
    const [accountId, setAccountId] = useState(strategy.brokerageApiId);
    const account = accounts.find(item => item.id === accountId);
    const [limit, setLimit] = useState(strategy.turnoverLimitRate ?? 15);
    const [open, setOpen] = useState(strategy.status === 'REGISTER');
    const [explain, setExplain] = useState(false);
    const [form, setForm] = useState(() => quarterlyConditions(strategy));
    const editable = strategy.status === 'REGISTER' && form &&
        form.buyConditions.every(rule => buys.includes(rule.type)) && form.sellConditions.every(rule => quarterlySells.includes(rule.type));
    const valid = editable && (!creating || account) && form && form.quarter && form.buyDate && form.sellDate >= form.buyDate && form.itemCnt > 0 && form.minTradingValue >= 100000000 &&
        form.minTradingValue <= 2147483647 && form.maxBudget > 0 && form.maxStockBudget > 0 && form.buyConditions.length > 0 &&
        form.buyConditions.every(rule => !buys.slice(2).includes(rule.type) || (orderTypes.includes(rule.subValue1) && Number(rule.subValue2) > 0)) &&
        form.sellConditions.every(rule => rule.type === 'STOP_LOSS' ? validStopLoss(rule) : Number(rule.subValue1) > 0);
    const metrics = form ? [
        quarterLabel(form) + ' · ' + form.buyDate + ' → ' + form.sellDate,
        ...([['minTradingValue', 'minTradingValue'], ['totalStocks', 'itemCnt'], ['budget', 'maxBudget'], ['perStock', 'maxStockBudget']] as const)
            .map(([label, field]) => tr(label) + ' ' + format(form[field])),
        tr('turnoverLimit') + ' ' + format(limit) + '%',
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
    const {i18n} = useTranslation();
    const dateFormat = new Intl.DateTimeFormat(i18n.resolvedLanguage || i18n.language,
        {year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', timeZone: 'UTC'});
    const dateLabel = (day: string) => day ? dateFormat.format(new Date(day + 'T00:00:00Z')) : '–';
    const displaySchedule = (item: QuarterlySchedule) => <span className="quarterly-schedule">
        <span className="quarterly-badge">Q{item.quarter}</span>
        <span>{dateLabel(item.buyDate)}</span><ArrowRight size={13}/><span>{dateLabel(item.sellDate)}</span>
    </span>;
    const options = form?.quarter ? [form, ...schedules.filter(item => item.quarter !== form.quarter)] : schedules;
    return <details className="trade-editor" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
            <summary><ChevronRight size={16}/>{tr('tradeConditions')}</summary>
            {!form ? <p>{t('stockAnalysis.radarNoResults')}</p> :
                <form className="trade-form" onSubmit={event => {
                    event.preventDefault();
                    if (valid) request({path: creating ? 'create' : 'conditions', title: tr(creating ? 'registerStrategy' : 'tradeConditions'),
                        details: [...(creating ? [account?.accountName ?? ''] : identity), ...metrics, ...rules.flatMap(group => [group.label, ...group.lines])],
                        body: {psId: strategy.psId, brokerageApiId: accountId, ...(creating && {turnoverLimitRate: limit}), ...form, sellConditions: form.sellConditions.map(sellPayload)}});
                }}>
                    <div className="trade-stack quarterly-fields">
                    {creating && <div className="trade-line trade-fields"><div className="trade-date">{tr('account')}
                        <CustomSelect portal ariaLabel={tr('account')} value={String(accountId || '')} placeholder={tr('account')}
                            options={accounts.map(account => ({value: String(account.id), label: account.accountName + ' · ' +
                                tr('total') + ' ' + format(balance(account).total) + ' · ' + tr('available') + ' ' + format(balance(account).available)}))}
                            onChange={value => setAccountId(Number(value))}/>
                        </div>
                        <button type="button" className="modal-action-cancel" disabled={!account} onClick={() => account && request({
                            title: tr('update_asset'), path: `assets/${account.id}`, details: [account.accountName],
                        })}>{tr('update_asset')}</button>
                    </div>}
                    <div className="trade-line trade-fields">
                        <div className="trade-date">{tr('schedule')}
                            <CustomSelect portal disabled={!editable} placeholder={tr('chooseSchedule')} value={String(form.quarter || '')} ariaLabel={tr('schedule')}
                                dropdownClassName="quarterly-options"
                                renderTriggerLabel={label => form.quarter ? displaySchedule(form) : label}
                                renderOption={option => displaySchedule(options.find(item => String(item.quarter) === option.value)!)}
                                options={options.map(item => ({value: String(item.quarter), label: quarterLabel(item) + ' · ' + dateLabel(item.buyDate) + ' → ' + dateLabel(item.sellDate)}))}
                                onChange={value => {
                                    const schedule = schedules.find(item => String(item.quarter) === value);
                                    if (schedule) setForm({...form, ...schedule});
                                }}/>
                        </div>
                        {(['buyDate', 'sellDate'] as const).map(key => {
                            const label = tr(key === 'buyDate' ? 'buyDay' : 'sellDay');
                            return <div className="trade-date" key={key}>{label}
                                <StockContextDateInput showWeekday label={label} disabled={!editable || !form.quarter} value={form[key]}
                                    min={key === 'sellDate' ? form.buyDate || undefined : undefined}
                                    onChange={value => setForm({...form, [key]: value})}/>
                            </div>;
                        })}
                        <label>{tr('totalStocks')}<input disabled={!editable} type="number" min={1} required value={form.itemCnt || ''}
                            onChange={e => setForm({...form, itemCnt: Number(e.target.value)})}/></label>
                        <div className="trade-date"><TradeHelp field="turnoverLimit"/>
                            <CustomSelect portal disabled={!creating} ariaLabel={tr('turnoverLimit')} value={String(limit)}
                                options={[5, 10, 15, 20, 25, 30, 100].map(rate => ({value: String(rate), label: rate + '%'}))}
                                onChange={value => setLimit(Number(value))}/>
                        </div>
                    </div>
                    <div className="trade-line trade-fields">
                        {([['minTradingValue', 'minTradingValue'], ['budget', 'maxBudget'], ['perStock', 'maxStockBudget']] as const)
                            .map(([label, field]) => <TradeAmount disabled={!editable} help={field === 'minTradingValue' ? field : undefined} key={field} label={tr(label)} budget={form[field]}
                                steps={[100000000, 10000000]} onChange={value => setForm({...form, [field]: value})}/>)}
                    </div>
                    <fieldset disabled={!editable || saving} className="trade-columns">
                        <RuleEditor buy rules={form.buyConditions} onChange={rules => setForm({...form, buyConditions: rules.map(normalizeRule)})}/>
                        <RuleEditor buy={false} choices={quarterlySells} rules={form.sellConditions}
                            onChange={rules => setForm({...form, sellConditions: rules.map(normalizeRule)})}/>
                    </fieldset>
                    </div>
                    <div className="trade-line trade-submit">
                        {!creating && <button type="button" className="modal-action-cancel" onClick={() => setOpen(false)}>{t('common:close')}</button>}
                        {editable ? <>
                            <button type="button" className="modal-action-cancel" disabled={saving}
                                onClick={() => onCancel ? onCancel() : setForm(quarterlyConditions(strategy))}>{t('common:cancel')}</button>
                            <button className="modal-action-submit" disabled={saving || !valid}>{creating ? tr('registerStrategy') : t('common:save')}</button>
                        </> : <button type="button" className="modal-action-cancel quarterly-locked" onClick={() => setExplain(true)}><LockKeyhole size={14} aria-hidden="true"/>{tr('locked')}</button>}
                    </div>
                </form>}
            {explain && <ConfirmModal title={tr('tradeConditions')} description={tr('lockedHelp')}
                options={[{value: 'close', label: t('common:close')}]} onClose={() => setExplain(false)} onSelect={() => setExplain(false)}/>}
        </details>;
}

export default function QuarterlyOverview({schedules = [], strategy, identity, request, saving}: {
    schedules?: QuarterlySchedule[]; strategy: Strategy; identity: string[]; request: Request; saving: boolean;
}) {
    const {tr, format, name} = useTradeLabels();
    const [amount, setAmount] = useState(0);
    const eligible = strategy.positions.filter(row => row.status === 'RUNNING' && row.endBuyDate && !row.startSellDate);
    const target = {psId: strategy.psId, brokerageApiId: strategy.brokerageApiId};
    return <>
        <QuarterlyForm strategy={strategy} schedules={schedules} identity={identity} request={request} saving={saving}/>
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
    </>;
}

function normalizeRule(rule: {type: string; subValue1?: string; subValue2?: string}) {
    return {type: rule.type, subValue1: rule.subValue1 ?? '', subValue2: rule.subValue2 ?? ''};
}
