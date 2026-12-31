import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {ArrowDownLeft, ArrowUpRight, Check, Plus, X} from 'lucide-react';
import {localTradeDay} from '../../services/manualTrade';
import {saleSummary, type DirectEntry, type TradeLeg} from './useTradeJournal';

type Draft = {date: string; price: string; quantity: string};
const draft = (leg?: TradeLeg): Draft => ({
    date: leg?.date ?? localTradeDay(), price: String(leg?.price ?? ''), quantity: String(leg?.quantity ?? ''),
});
const parse = ({date, price, quantity}: Draft): TradeLeg => ({date, price: Number(price), quantity: Number(quantity)});

function TradeFields({value, onChange, money, minDate, remove}: {
    value: Draft; onChange: (value: Draft) => void; money: Intl.NumberFormat; minDate?: string; remove?: () => void;
}) {
    const {t} = useTranslation('main');
    const sale = !!remove;
    const Icon = sale ? ArrowUpRight : ArrowDownLeft;
    const {price, quantity} = parse(value);
    return <div className="journal-fields" data-sale={sale}>
        <strong><Icon size={16}/>{t(sale ? 'stockAnalysis.trade.sell' : 'stockAnalysis.trade.buySide')}{!sale && ' *'}</strong>
        {(['date', 'price', 'quantity'] as const).map(key => <label key={key}>
            {t('stockAnalysis.journal.' + key)}
            <input type={key === 'date' ? 'date' : 'number'} required value={value[key]}
                {...(key === 'date' ? {min: minDate, max: localTradeDay()} : {min: '0.00000001', step: '0.00000001', placeholder: '0'})}
                onChange={event => onChange({...value, [key]: event.target.value})}/>
        </label>)}
        <output><small>{t(sale ? 'stockAnalysis.history.sellAmount' : 'stockAnalysis.history.buyAmount')}</small>
            <b>{price > 0 && quantity > 0 ? money.format(price * quantity) : '–'}</b></output>
        {remove && <button type="button" aria-label={t('common:delete')} onClick={remove}><X size={16}/></button>}
    </div>;
}

export default function DirectTradeEditor({entry, addSale, stockKey, money, onSave, onCancel}: {
    entry?: DirectEntry; addSale?: boolean; stockKey: string; money: Intl.NumberFormat; onSave: (row: DirectEntry) => void; onCancel: () => void;
}) {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string) => t('stockAnalysis.journal.' + key);
    const [purchase, setPurchase] = useState(() => draft(entry));
    const [sales, setSales] = useState(() => {
        const existing = entry?.sales ?? [];
        const items = existing.map(draft);
        if (entry && addSale) items.push({...draft(), quantity: String(saleSummary(entry, existing).remaining)});
        return items;
    });
    const buy = parse(purchase);
    const legs = sales.map(parse);
    const {remaining, realized} = saleSummary(buy, legs);
    const error = remaining < 0 ? tr('oversold') : sales.some(s => s.date && s.date < purchase.date) ? tr('early') : '';
    const complete = [buy, ...legs].every(leg => leg.date && leg.quantity > 0 && leg.price > 0 && Number.isFinite(leg.price * leg.quantity));
    return <form className="journal-editor" onSubmit={event => {
        event.preventDefault();
        if (!complete || error) return;
        onSave({...buy, source: 'direct', side: 'BUY', id: entry?.id ?? crypto.randomUUID(), key: stockKey, sales: legs});
    }}>
        <div className="journal-editor-title"><strong>{entry ? t('common:edit') : tr('add')}</strong>
            <span>{tr('direct')} · {money.resolvedOptions().currency}</span></div>
        <TradeFields value={purchase} onChange={setPurchase} money={money}/>
        {sales.map((sale, index) => <TradeFields key={index} value={sale} minDate={purchase.date} money={money}
            onChange={value => setSales(sales.map((item, i) => index === i ? value : item))}
            remove={() => setSales(sales.filter((_, i) => index !== i))}/>)}
        <button type="button" className="journal-sale-add" disabled={remaining <= 0 && sales.length > 0}
            onClick={() => setSales([...sales, {...draft(), quantity: remaining > 0 ? String(remaining) : ''}])}>
            <Plus size={15}/>{tr('addSale')}</button>
        <footer>
            <div aria-live="polite">{error ? <span role="alert">{error}</span> : <>
                {tr('remaining')} <b>{remaining.toLocaleString(i18n.language, {maximumFractionDigits: 8})}</b>
                {sales.length > 0 && complete && <>{tr('realized')} <b data-direction={realized >= 0 ? 'up' : 'down'}>{money.format(realized)}</b></>}
            </>}</div>
            <button type="button" onClick={onCancel}>{t('common:cancel')}</button>
            <button type="submit" disabled={!complete || !!error}><Check size={15}/>{t('common:save')}</button>
        </footer>
    </form>;
}
