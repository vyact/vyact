import {useMemo, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Plus, Trash2} from 'lucide-react';
import TradePriceViews from './TradePriceViews';
import {stockWatchlistKey} from '../../utils/stockSymbols';
import StockContextDateInput from './StockContextDateInput';
import AmountInput from '../CalcStudio/AmountInput';
import CustomSelect from '../CustomSelect/CustomSelect';
import {localTradeDay, validStopLoss, buys, sells, orderTypes, type Conditions, type Instrument, type Rule} from '../../services/manualTrade';

const BUDGET_STEPS = [10_000_000, 1_000_000, 100_000, 10_000];

function RuleEditor({buy, rules, onChange}: {buy: boolean; rules: Rule[]; onChange: (rules: Rule[]) => void}) {
    const {t} = useTranslation('main');
    const tr = (key: string) => t(`stockAnalysis.trade.${key}`);
    const choices = buy ? buys : sells;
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
            {!buy && rule.type !== 'STOP_LOSS' && <label>{rule.type === sells[0] ? '%' : 'KRW'}<input type="number" required
                max={rule.type === sells[1] ? 2147483647 : undefined} min={rule.type === sells[0] ? 0.01 : 1} step={rule.type === sells[0] ? 0.01 : 1}
                value={rule.subValue1 ?? ''} onChange={e => patch(index, {...rule, subValue1: e.target.value})}/></label>}
            <button type="button" className="trade-rule-remove" aria-label={t('common:delete')}
                onClick={() => onChange(rules.filter(item => item !== rule))}><Trash2 size={16} aria-hidden="true"/></button>
        </div>)}
    </div>;
}

export default function ManualTradeForm({favorites, initial, instruments, editing, onApply, onReset}: {
    favorites: string[]; initial: Conditions; instruments: Instrument[]; editing?: Instrument;
    onApply: (instrument: Instrument, conditions: Conditions) => void; onReset: () => void;
}) {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string) => t(`stockAnalysis.trade.${key}`);
    const [form, setForm] = useState(initial);
    const [id, setId] = useState('');
    const stock = editing ?? instruments.find(item => String(item.id) === id);
    const options = useMemo(() => instruments.map(item => ({value: String(item.id),
        label: (i18n.resolvedLanguage === 'ko' ? item.name : item.nameEn || item.name) + ' · ' + item.stocksNo,
    })), [instruments, i18n.resolvedLanguage]);
    const [favoritesOnly, setFavoritesOnly] = useState(false);
    const favoriteOptions = useMemo(() => {
        const byKey = new Map(instruments.map((item, index) => [stockWatchlistKey('KR', item.stocksNo), options[index]]));
        return favorites.flatMap(key => byKey.get(key) ?? []);
    }, [favorites, instruments, options]);
    const [today] = useState(() => localTradeDay());
    const valid = stock && form.buyDate && (!form.sellDate || form.sellDate >= form.buyDate) && form.budget > 0 && Number.isSafeInteger(form.budget) && form.buyConditions.length && (form.sellDate || form.sellConditions.length)
        && form.sellConditions.every(rule => rule.type !== 'STOP_LOSS' || validStopLoss(rule))
        && form.buyConditions.every(rule => !buys.slice(2).includes(rule.type) || rule.subValue1);
    return <form className="trade-card trade-form" onSubmit={event => {
        event.preventDefault();
        if (stock && valid) onApply(stock, form);
    }}>
        <div className="trade-line trade-fields">
            <div className="trade-instrument">
                {stock && <TradePriceViews row={{stocksNo: stock.stocksNo, stocksName: stock.name, stocksNameEn: stock.nameEn}}
                    buyDay={form.buyDate}/>}
                {editing ? <strong>{editing.name} · {editing.stocksNo}</strong> :
                    <CustomSelect portal searchable optionsPageSize={60} options={favoritesOnly ? favoriteOptions : options}
                        value={id} onChange={setId} renderTriggerLabel={label => options.find(item => item.value === id)?.label ?? label}
                        header={<div className="stock-watchlist-switch trade-stock-tabs" role="group" aria-label={t('stockAnalysis.listView')}>
                            <button type="button" aria-pressed={!favoritesOnly} onMouseDown={event => event.preventDefault()}
                                onClick={() => setFavoritesOnly(false)}>{t('stockAnalysis.allStocks')}</button>
                            <button type="button" aria-pressed={favoritesOnly} onMouseDown={event => event.preventDefault()}
                                onClick={() => setFavoritesOnly(true)}>{t('stockAnalysis.watchlist')}
                                <span className="stock-watchlist-count">{favoriteOptions.length}</span>
                            </button>
                        </div>}
                        placeholder={tr('search')} searchPlaceholder={tr('search')} ariaLabel={tr('search')}/>}
            </div>
            {(['buyDate', 'sellDate'] as const).map(field => {
                const label = tr(field === 'buyDate' ? 'buyDay' : 'sellDay');
                return <div key={field} className="trade-date">{label}
                    <StockContextDateInput label={label} value={form[field]} today={today}
                        min={field === 'sellDate' ? form.buyDate || undefined : undefined} disabled={false}
                        onChange={value => setForm({...form, [field]: value})}/>
                </div>;
            })}
            <label>{tr('budget')} · KRW<AmountInput required value={form.budget ? String(form.budget) : ''}
                onChange={value => {
                    if (/^\d*$/.test(value) && Number.isSafeInteger(Number(value))) setForm({...form, budget: Number(value)});
                }}/></label>
            <div className="trade-line trade-amounts">
                {BUDGET_STEPS.map(amount => <button type="button" key={amount} className="modal-action-cancel"
                    disabled={!Number.isSafeInteger(form.budget + amount)}
                    onClick={() => setForm({...form, budget: form.budget + amount})}>+{tr('step' + amount)}</button>)}
                <button type="button" className="modal-action-cancel trade-reset" disabled={!form.budget}
                    onClick={() => setForm({...form, budget: 0})}>{tr('budgetReset')}</button>
            </div>
        </div>
        <div className="trade-columns">
            <RuleEditor buy rules={form.buyConditions} onChange={buyConditions => setForm({...form, buyConditions})}/>
            <RuleEditor buy={false} rules={form.sellConditions} onChange={sellConditions => setForm({...form, sellConditions})}/>
        </div>
        <div className="trade-line trade-submit">
            <button type="button" className="modal-action-cancel" onClick={onReset}>{t('common:cancel')}</button>
            <button type="submit" className="modal-action-submit" disabled={!valid}>{editing ? t('common:edit') : tr('add')}</button>
        </div>
    </form>;
}
