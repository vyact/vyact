import {useTranslation} from 'react-i18next';
import {Plus, Trash2} from 'lucide-react';
import AmountInput from '../CalcStudio/AmountInput';
import CustomSelect from '../CustomSelect/CustomSelect';
import {buys, maPeriods, sells, orderTypes, type Rule} from '../../services/manualTrade';
import {TradeHelp} from './TradeStockDetails';
import {useTradeLabels} from './useTradeLabels';

const BUDGET_STEPS = [10_000_000, 1_000_000, 100_000, 10_000];

export function RuleEditor({buy, rules, onChange, choices = buy ? buys : sells}: {choices?: string[]; buy: boolean; rules: Rule[]; onChange: (rules: Rule[]) => void}) {
    const {t} = useTranslation('main');
    const tr = (key: string) => t(`stockAnalysis.trade.${key}`);
    const next = choices.find(type => !rules.some(rule => rule.type === type));
    const label = tr(buy ? 'buyCondition' : 'sellCondition');
    const patch = (index: number, rule: Rule) => onChange(rules.map((old, i) => i === index ? rule : old));
    return <div className="trade-rules" data-side={buy ? 'buy' : 'sell'}>
        <div className="trade-line"><strong>{label}</strong>
            <button type="button" className="settings-icon-button" disabled={!next} aria-label={label}
                onClick={() => next && onChange([...rules, {type: next}])}><Plus size={15}/></button>
        </div>
        {rules.map((rule, index) => <div className="trade-line trade-rule" key={rule.type}>
            <CustomSelect portal ariaLabel={label} value={rule.type} options={choices.map(type => ({
                value: type, label: tr(type), disabled: rules.some(other => other !== rule && other.type === type),
            }))} onChange={type => patch(index, {type})}/>
            {buy && ['BUY_MORNING', 'BUY_AFTERNOON'].includes(rule.type) && <>
                <CustomSelect portal ariaLabel={tr('orderStrategy')} placeholder={tr('orderStrategy')} value={rule.subValue1 || ''}
                    options={orderTypes.map(value => ({value, label: tr(value)}))}
                    onChange={subValue1 => patch(index, {...rule, subValue1})}/>
                <label>{tr('orderGap')}<input type="number" min="1" max={Math.floor(2147483647 / 60)} required value={rule.subValue2 ?? ''}
                    onChange={e => patch(index, {...rule, subValue2: e.target.value})}/></label>
            </>}
            {rule.type === 'STOP_LOSS' && <>
                <CustomSelect portal ariaLabel={tr('stopLossType')} placeholder={tr('stopLossType')} value={rule.subValue1 || ''}
                    options={['PRICE', 'RATE'].map(value => ({value, label: tr(value)}))}
                    onChange={subValue1 => patch(index, {type: rule.type, subValue1})}/>
                <label>{tr('stopLossValue')}<input required disabled={!rule.subValue1}
                    inputMode={rule.subValue1 === 'PRICE' ? 'numeric' : 'decimal'} value={rule.subValue2 ?? ''}
                    onChange={event => {
                        const value = event.target.value;
                        const pattern = rule.subValue1 === 'PRICE' ? /^[1-9]\d*$/ : /^\d*\.?\d*$/;
                        if (!value || pattern.test(value)) patch(index, {...rule, subValue2: value});
                    }}
                    onBlur={() => {
                        if (!Number(rule.subValue2)) patch(index, {...rule, subValue2: ''});
                    }}/></label>
            </>}
            {rule.type === 'BELOW_MA' && <CustomSelect portal ariaLabel={tr('BELOW_MA')} placeholder={tr('BELOW_MA')}
                value={rule.subValue1 || ''} options={maPeriods.map(value => ({
                    value, label: t('stockAnalysis.trade.maDays', {n: value}),
                }))} onChange={subValue1 => patch(index, {type: rule.type, subValue1})}/>}
            {!buy && rule.type !== 'BELOW_MA' && rule.type !== 'STOP_LOSS' && <label>{rule.type !== sells[1] ? '%' : 'KRW'}<input type="number" required
                max={rule.type === sells[1] ? 2147483647 : undefined} min={rule.type !== sells[1] ? 0.01 : 1} step={rule.type !== sells[1] ? 0.01 : 1}
                value={rule.subValue1 ?? ''} onChange={e => patch(index, {...rule, subValue1: e.target.value})}/></label>}
            <button type="button" className="trade-rule-remove" aria-label={t('common:delete')}
                onClick={() => onChange(rules.filter(item => item !== rule))}><Trash2 size={16} aria-hidden="true"/></button>
        </div>)}
    </div>;
}

export function TradeAmount({budget, label, disabled = false, help, onChange, steps}: {
    disabled?: boolean; help?: 'minTradingValue' | 'additionalAmount'; budget: number; label: string; onChange: (amount: number) => void; steps?: number[];
}) {
    return <>
            <div className="trade-date">
                <span>{help ? <TradeHelp field={help}/> : label}{help !== 'additionalAmount' && ' · KRW'}</span>
                {help === 'additionalAmount' && <span className="trade-currency">KRW</span>}
                <AmountInput aria-label={label} disabled={disabled} required value={budget ? String(budget) : ''}
                onChange={value => {
                    if (/^\d*$/.test(value) && Number.isSafeInteger(Number(value))) onChange(Number(value));
                }}/>
            </div>
            <TradeAmountButtons budget={budget} disabled={disabled} steps={steps} onChange={onChange}/>
    </>;
}

export function TradeAmountButtons({budget, disabled, onChange, steps = BUDGET_STEPS, resetValue = 0, max = Number.MAX_SAFE_INTEGER}: {
    resetValue?: number;
    max?: number;
    budget: number; disabled: boolean; onChange: (amount: number) => void; steps?: number[];
}) {
    const {tr} = useTradeLabels();
    return <div className="trade-line trade-amounts">
        {steps.map(amount => <button type="button" key={amount} className="modal-action-cancel"
            disabled={disabled || budget + amount > max || !Number.isSafeInteger(budget + amount)}
            onClick={() => onChange(budget + amount)}>+{tr('step' + amount)}</button>)}
        <button type="button" className="modal-action-cancel trade-reset" disabled={disabled || budget === resetValue}
            onClick={() => onChange(resetValue)}>{tr('budgetReset')}</button>
    </div>;
}
