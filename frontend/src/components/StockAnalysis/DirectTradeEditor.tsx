import StockContextDateInput from './StockContextDateInput';
import {DirectResults} from './JournalFees';
import {useEffect, useState} from 'react';
import {stockAnalysis, type StockMarket} from '../../services/stockAnalysis';
import {lastClosedDay} from './journalClose';
import {useTranslation} from 'react-i18next';
import {Check, Plus, X} from 'lucide-react';
import {localTradeDay} from '../../services/manualTrade';
import {saleSummary, type DirectEntry, type JournalFees, type TradeLeg} from './useTradeJournal';

type Draft = {date: string; price: string; quantity: string};
const draft = (leg?: TradeLeg): Draft => ({
    date: leg?.date ?? localTradeDay(), price: String(leg?.price ?? ''), quantity: String(leg?.quantity ?? ''),
});
const parse = ({date, price, quantity}: Draft): TradeLeg => ({date, price: Number(price), quantity: Number(quantity)});

function TradeFields({value, onChange, money, close, available, minDate, remove}: {
    close?: number; available?: number; value: Draft; onChange: (value: Draft) => void; money: Intl.NumberFormat; minDate?: string; remove?: () => void;
}) {
    const {t} = useTranslation('main');
    const sale = !!remove;
    const setQuantity = (amount: number) => onChange({...value, quantity: amount > 0 ? String(Number(amount.toFixed(8))) : ''});
    const today = localTradeDay();
    const dateLabel = t('stockAnalysis.journal.date');
    const {price, quantity} = parse(value);
    return <div className="journal-fields" data-sale={sale}>
        <strong>{t(sale ? 'stockAnalysis.trade.sell' : 'stockAnalysis.trade.buySide')}{!sale && ' *'}</strong>
        <div className="journal-date">
            {dateLabel}
            <StockContextDateInput label={dateLabel} value={value.date} min={minDate || undefined}
                max={today} today={today} disabled={false} onChange={date => onChange({...value, date})}/>
        </div>
        {(['price', 'quantity'] as const).map(key => <label key={key}>
            {t('stockAnalysis.journal.' + key)}
            <input type="number" required value={value[key]} min="0.00000001" step="0.00000001" placeholder="0"
                onChange={event => onChange({...value, [key]: event.target.value})}/>
        </label>)}
        <output><small>{t(sale ? 'stockAnalysis.history.sellAmount' : 'stockAnalysis.history.buyAmount')}</small>
            <b>{price > 0 && quantity > 0 ? money.format(price * quantity) : '–'}</b></output>
        {remove && <button type="button" aria-label={t('common:delete')} onClick={remove}><X size={16}/></button>}
        <div className="journal-shortcuts">
            <button type="button" disabled={!close} onClick={() => close && onChange({...value, price: String(close)})}>
                {t('stockAnalysis.journal.useClose')}{close ? ' · ' + money.format(close) : ''}
            </button>
        </div>
        <div className="journal-shortcuts">
            {[1, 10, 100].map(step => <button type="button" key={step} disabled={available != null && quantity + step > available}
                onClick={() => setQuantity(quantity + step)}>+{step}</button>)}
            {available != null && <button type="button" disabled={available <= 0}
                onClick={() => setQuantity(available)}>{t('stockAnalysis.journal.sellAll')}</button>}
            <button type="button" onClick={() => setQuantity(0)}>{t('stockAnalysis.ranking.reset')}</button>
        </div>
    </div>;
}

export default function DirectTradeEditor({rates, entry, addSale, stockKey, money, onSave, onCancel}: {
    rates?: JournalFees; entry?: DirectEntry; addSale?: boolean; stockKey: string; money: Intl.NumberFormat; onSave: (row: DirectEntry) => void; onCancel: () => void;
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
    const [market, symbol] = stockKey.split(':', 2);
    const through = lastClosedDay(market as StockMarket);
    const [history, setHistory] = useState<{symbol: string; prices: Map<string, number>}>();
    useEffect(() => {
        const controller = new AbortController();
        void stockAnalysis.prices(symbol, controller.signal).then(rows => {
            const prices = new Map(rows.filter(row => row.day <= through && row.close > 0).map(row => [row.day, row.close]));
            if (!controller.signal.aborted) setHistory({symbol, prices});
        }).catch(() => { /* Manual entry remains available. */ });
        return () => controller.abort();
    }, [symbol, through]);
    const closes = history?.symbol === symbol ? history.prices : undefined;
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
            <span>{tr('direct')} · {money.resolvedOptions().currency}</span></div>
        <TradeFields close={closes?.get(purchase.date)} value={purchase} onChange={setPurchase} money={money}/>
        {sales.map((sale, index) => <TradeFields key={index} value={sale} minDate={purchase.date} money={money}
            close={closes?.get(sale.date)} available={Number((remaining + legs[index].quantity).toFixed(8))}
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
