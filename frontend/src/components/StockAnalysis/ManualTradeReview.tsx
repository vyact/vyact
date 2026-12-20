import {useTranslation} from 'react-i18next';
import {ArrowRight} from 'lucide-react';
import type {Conditions, Instrument, Rule} from '../../services/manualTrade';
import {useTradeLabels} from './useTradeLabels';
import './ManualTradeReview.css';

function ConditionGroup({buy, rules}: {buy: boolean; rules: Rule[]}) {
    const {tr} = useTradeLabels();
    const {i18n} = useTranslation();
    const minutes = new Intl.NumberFormat(i18n.language, {style: 'unit', unit: 'minute'});
    const number = new Intl.NumberFormat(i18n.language, {maximumFractionDigits: 20});
    function valueFor(rule: Rule) {
        if (buy) return rule.subValue1 && <>
            <b>{tr(rule.subValue1)}</b>
            <small>{tr('orderGap')} {minutes.format(Number(rule.subValue2))}</small>
        </>;
        const stop = rule.type === 'STOP_LOSS';
        const price = stop ? rule.subValue1 === 'PRICE' : rule.type === 'SELL_PRICE';
        const value = number.format(Number(stop ? rule.subValue2 : rule.subValue1));
        return <b>{price ? value + ' KRW' : (stop ? '−' : '+') + value + '%'}</b>;
    }
    return <section data-side={buy ? 'buy' : 'sell'}>
        <h3>{tr(buy ? 'buyCondition' : 'sellCondition')}</h3>
        <ul>{rules.map(rule => <li key={rule.type}>
            <span>{tr(rule.type)}</span>
            <div>{valueFor(rule)}</div>
        </li>)}</ul>
    </section>;
}

export default function ManualTradeReview({accountName, stock, form}: {
    accountName: string; stock: Instrument; form: Conditions;
}) {
    const {tr, format} = useTradeLabels();
    return <div className="manual-review stock-market-colors" data-market="KR">
        <div className="manual-review-overview">
            <div><small>{accountName}</small><strong>{stock.name} <small>{stock.stocksNo}</small></strong></div>
            <div><small>{tr('budget')}</small><strong>{format(form.budget)} KRW</strong></div>
        </div>
        <div className="manual-review-dates">
            <span>{tr('buyDay')} <b>{form.buyDate}</b></span><ArrowRight size={14} aria-hidden="true"/>
            <span>{tr('sellDay')} <b>{form.sellDate || '–'}</b></span>
        </div>
        <div className="manual-review-groups">
            <ConditionGroup buy rules={form.buyConditions}/>
            {!!form.sellConditions.length && <ConditionGroup buy={false} rules={form.sellConditions}/>}
        </div>
    </div>;
}
