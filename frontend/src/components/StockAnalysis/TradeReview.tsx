import {useTranslation} from 'react-i18next';
import {ArrowRight} from 'lucide-react';
import {quarterLabel, type quarterlyConditions, type Conditions, type Instrument, type Rule} from '../../services/manualTrade';
import {useTradeLabels} from './useTradeLabels';
import './TradeReview.css';

function ConditionGroup({buy, rules}: {buy: boolean; rules: Rule[]}) {
    const {tr} = useTradeLabels();
    const {i18n, t} = useTranslation('main');
    const minutes = new Intl.NumberFormat(i18n.language, {style: 'unit', unit: 'minute'});
    const number = new Intl.NumberFormat(i18n.language, {maximumFractionDigits: 20});
    function valueFor(rule: Rule) {
        if (buy) return rule.subValue1 && <>
            <b>{tr(rule.subValue1)}</b>
            <small>{tr('orderGap')} {minutes.format(Number(rule.subValue2))}</small>
        </>;
        if (rule.type === 'BELOW_MA') return <b>{t('stockAnalysis.trade.maDays', {n: rule.subValue1})}</b>;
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

type ReviewProps = {accountName: string} & (
    {stock: Instrument; form: Conditions} |
    {form: NonNullable<ReturnType<typeof quarterlyConditions>>; limit: number; psId: number}
);

export default function TradeReview(props: ReviewProps) {
    const {accountName, form} = props;
    const {tr, format} = useTradeLabels();
    return <div className="trade-review stock-market-colors" data-market="KR">
        <div className="trade-review-overview">
            <div><small>{accountName}</small><strong>
                {'stock' in props ? <>{props.stock.name} <small>{props.stock.stocksNo}</small></> :
                    <>{quarterLabel(props.form)} {props.psId > 0 && <small>· {tr('psId')} {props.psId}</small>}</>}
            </strong></div>
            <div><small>{tr('budget')}</small><strong>{format('budget' in form ? form.budget : form.maxBudget)} KRW</strong></div>
        </div>
        <div className="trade-review-dates">
            <span>{tr('buyDay')} <b>{form.buyDate}</b></span><ArrowRight size={14} aria-hidden="true"/>
            <span>{tr('sellDay')} <b>{form.sellDate || '–'}</b></span>
        </div>
        {'limit' in props && <div className="trade-review-metrics">
            <div><small>{tr('minTradingValue')}</small><b>{format(props.form.minTradingValue)}</b></div>
            <div><small>{tr('totalStocks')}</small><b>{format(props.form.itemCnt)}</b></div>
            <div><small>{tr('perStock')}</small><b>{format(props.form.maxStockBudget)}</b></div>
            <div><small>{tr('turnoverLimit')}</small><b>{format(props.limit)}%</b></div>
        </div>}
        <div className="trade-review-groups">
            <ConditionGroup buy rules={form.buyConditions}/>
            {!!form.sellConditions.length && <ConditionGroup buy={false} rules={form.sellConditions}/>}
        </div>
    </div>;
}
