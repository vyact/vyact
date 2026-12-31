import {formatAmountInput} from '../CalcStudio/amountFormat';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import {Tooltip} from '../common/Tooltip/Tooltip';
import StockContextDateInput from './StockContextDateInput';
import {DirectResults} from './JournalFees';
import {Fragment, useState} from 'react';
import type {JournalClose} from './journalClose';
import {useTranslation} from 'react-i18next';
import {ArrowDownLeft, ArrowUpRight, Check, Plus} from 'lucide-react';
import {localTradeDay} from '../../services/manualTrade';
import {saleSummary, type DirectEntry, type JournalFees, type TradeLeg} from './useTradeJournal';

type Draft = {date: string; price: string; quantity: string};
const draft = (leg?: TradeLeg): Draft => ({
    date: leg?.date ?? localTradeDay(), price: String(leg?.price ?? ''), quantity: String(leg?.quantity ?? ''),
});
const parse = ({date, price, quantity}: Draft): TradeLeg => ({date, price: Number(price), quantity: Number(quantity)});

function TradeFields({value, onChange, money, closingPrice, available, minDate, remove}: {
    closingPrice?: JournalClose | null; available?: number; value: Draft; onChange: (value: Draft) => void; money: Intl.NumberFormat; minDate?: string; remove?: () => void;
}) {
    const {t, i18n} = useTranslation('main');
    const sale = !!remove;
    const SideIcon = sale ? ArrowDownLeft : ArrowUpRight;
    const close = closingPrice?.close;
    const closeHint = closingPrice === undefined ? t('common:loading')
        : closingPrice ? closingPrice.day + ' · ' + closingPrice.close.toLocaleString(money.resolvedOptions().locale, {maximumFractionDigits: 8})
        : t('stockAnalysis.journal.closeFailed');
    const setQuantity = (amount: number) => onChange({...value, quantity: amount > 0 ? String(Number(amount.toFixed(8))) : ''});
    const today = localTradeDay();
    const dateLabel = t('stockAnalysis.journal.date');
    const {price, quantity} = parse(value);
    return <div className="journal-fields" data-sale={sale}>
        <strong className="journal-side">
            <SideIcon size={15} strokeWidth={2.5} aria-hidden="true"/>
            {t(sale ? 'stockAnalysis.trade.sell' : 'stockAnalysis.trade.buySide')}
            {!sale && <sup>*</sup>}
        </strong>
        <div className="journal-date">
            {dateLabel}
            <StockContextDateInput label={dateLabel} value={value.date} min={minDate || undefined}
                max={today} today={today} disabled={false} onChange={date => onChange({...value, date})}/>
        </div>
        {(['price', 'quantity'] as const).map(key => <Fragment key={key}>
            <label>
                {t('stockAnalysis.journal.' + key)}
                <span className="journal-number">
                    <input type="number" required value={value[key]} min="0.00000001" step="0.00000001" placeholder="0"
                        onChange={event => onChange({...value, [key]: event.target.value})}/>
                    {value[key] && <span aria-hidden="true">{formatAmountInput(value[key], i18n.language)}</span>}
                </span>
            </label>
            <div className="journal-shortcuts">
                {key === 'price' ? <Tooltip content={closeHint}>
                    <span tabIndex={close ? undefined : 0}>
                        <button type="button" disabled={!close} onClick={() => close && onChange({...value, price: String(close)})}>
                            {t('stockAnalysis.journal.useClose')}
                        </button>
                    </span>
                </Tooltip> : <>
                    {[10, 100, 1000, 10000].map(step => <button type="button" key={step} disabled={available != null && quantity + step > available}
                        onClick={() => setQuantity(quantity + step)}>+{t('stockAnalysis.journal.step' + step)}</button>)}
                    {available != null && <button type="button" disabled={available <= 0}
                        onClick={() => setQuantity(available)}>{t('stockAnalysis.journal.sellAll')}</button>}
                    <button type="button" onClick={() => setQuantity(0)}>{t('stockAnalysis.ranking.reset')}</button>
                </>}
            </div>
        </Fragment>)}
        <output><small>{t(sale ? 'stockAnalysis.history.sellAmount' : 'stockAnalysis.history.buyAmount')}</small>
            <b>{price > 0 && quantity > 0 ? money.format(price * quantity) : '–'}</b></output>
        {remove && <ModalCloseButton aria-label={t('common:delete')} onClick={remove}/>}
    </div>;
}

export default function DirectTradeEditor({closingPrice, rates, entry, addSale, stockKey, money, onSave, onCancel}: {
    closingPrice?: JournalClose | null; rates?: JournalFees; entry?: DirectEntry; addSale?: boolean; stockKey: string; money: Intl.NumberFormat; onSave: (row: DirectEntry) => void; onCancel: () => void;
}) {
    const {t} = useTranslation('main');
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
    const {remaining} = saleSummary(buy, legs);
    const error = remaining < 0 ? tr('oversold') : sales.some(s => s.date && s.date < purchase.date) ? tr('early') : '';
    const complete = [buy, ...legs].every(leg => leg.date && leg.quantity > 0 && leg.price > 0 && Number.isFinite(leg.price * leg.quantity));
    return <form className="journal-editor" onSubmit={event => {
        event.preventDefault();
        if (!complete || error) return;
        onSave({...buy, source: 'direct', side: 'BUY', id: entry?.id ?? crypto.randomUUID(), key: stockKey, sales: legs});
    }}>
        <div className="journal-editor-title"><strong>{entry ? t('common:edit') : tr('add')}</strong>
            <span>{money.resolvedOptions().currency}</span></div>
        <TradeFields closingPrice={closingPrice} value={purchase} onChange={setPurchase} money={money}/>
        {sales.map((sale, index) => <TradeFields key={index} value={sale} minDate={purchase.date} money={money}
            closingPrice={closingPrice} available={Number((remaining + legs[index].quantity).toFixed(8))}
            onChange={value => setSales(sales.map((item, i) => index === i ? value : item))}
            remove={() => setSales(sales.filter((_, i) => index !== i))}/>)}
        <button type="button" className="journal-sale-add"
            onClick={() => setSales([...sales, {...draft(), quantity: remaining > 0 ? String(remaining) : ''}])}>
            <Plus size={15}/>{tr('addSale')}</button>
        <footer>
            <div aria-live="polite">{error ? <span role="alert">{error}</span> : rates && complete &&
                <DirectResults buy={buy} sales={legs} rates={rates} money={money}/>}</div>
            <button type="button" onClick={onCancel}>{t('common:cancel')}</button>
            <button type="submit" disabled={!complete || !!error}><Check size={15}/>{t('common:save')}</button>
        </footer>
    </form>;
}
