import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {formatTradeTimestamp} from './tradeTimestamp';
import type {useTradeJournal} from './useTradeJournal';
import './TradeJournal.css';

export type Journal = ReturnType<typeof useTradeJournal>;

export function JournalStatus({journal}: {journal: Journal}) {
    const {t} = useTranslation('main');
    return <>
        {journal.loading && <small role="status">{t('stockAnalysis.loading')}</small>}
        {journal.syncError && <button className="modal-action-cancel" onClick={journal.retry}>
            {t('stockAnalysis.connection.failed')} · {t('stockAnalysis.retry')}</button>}
        {journal.failed && <button className="modal-action-cancel" onClick={journal.retrySave}>
            {t('stockAnalysis.journal.title')} · {t('stockAnalysis.connection.failed')} · {t('stockAnalysis.retry')}</button>}
    </>;
}

export default function TradeJournal({journal, stockKey, currency, embedded = false}: {embedded?: boolean; journal: Journal; stockKey: string; currency: string}) {
    const {t, i18n} = useTranslation('main');
    const [adding, setAdding] = useState(!embedded);
    const [deleting, setDeleting] = useState('');
    const rows = journal.entries.get(stockKey) ?? [];
    const tr = (key: string) => t('stockAnalysis.journal.' + key);
    const buy = t('stockAnalysis.trade.buySide');
    const sell = t('stockAnalysis.trade.sell');
    const now = new Date();
    const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const money = new Intl.NumberFormat(i18n.language, {style: 'currency', currency, maximumFractionDigits: 8});
    return <section className="stock-analysis-detail-panel trade-journal">
        {embedded && <button className="journal-add" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            {adding ? t('common:cancel') : '+ ' + tr('add')}
        </button>}
        {adding && <form onSubmit={event => {
            event.preventDefault();
            const form = event.currentTarget;
            const data = new FormData(form);
            const price = Number(data.get('price'));
            const quantity = Number(data.get('quantity'));
            if (!(price * quantity > 0 && Number.isFinite(price * quantity))) return;
            const id = crypto.randomUUID();
            void journal.save(items => [{id, key: stockKey, source: 'direct',
                date: String(data.get('date')), side: data.get('side') === 'BUY' ? 'BUY' : 'SELL',
                price, quantity}, ...items]);
            form.reset();
        }}>
            <label>{tr('date')}<input type="date" name="date" required defaultValue={today} max={today}/></label>
            <label>{tr('side')}<select name="side"><option value="BUY">{buy}</option><option value="SELL">{sell}</option></select></label>
            {['price', 'quantity'].map(field => <label key={field}>{tr(field)} {field === 'price' && currency}
                <input name={field} type="number" required min="0.00000001" step="any"/></label>)}
            <button type="submit" className="modal-action-confirm">{tr('add')}</button>
        </form>}
        {!embedded && <JournalStatus journal={journal}/>}
        {!rows.length && !journal.loading && <p>{tr('empty')}</p>}
        {rows.map(row => {
            if (row.source !== 'direct') {
                const position = row.position;
                const label = (key: string) => t('stockAnalysis.trade.' + key);
                return <article className="journal-position" key={row.id}>
                    <div><strong>{label(row.source === 'manual' ? 'title' : 'quarterly')}</strong>
                        <small>{label('positionId')} {position.id} · {label('s_' + position.status.toLowerCase())}</small>
                    </div>
                    {([
                        ['BUY', buy, position.buyTtP, position.buyTtVol, position.endBuyDate || position.startBuyDate || position.buyDate],
                        ['SELL', sell, position.sellTtP, position.sellTtVol, position.endSellDate || position.startSellDate],
                    ] as const).map(([side, title, amount, quantity, date]) =>
                        <div key={side} data-side={side}>
                            <strong>{title} · {quantity > 0 ? money.format(amount) : '–'}</strong>
                            {quantity > 0 && <small>{money.format(Math.floor(amount / quantity))} × {quantity.toLocaleString(i18n.language)}</small>}
                            <small>{quantity > 0 ? formatTradeTimestamp(date) : '–'}</small>
                        </div>)}
                </article>;
            }
            return <article key={row.id} data-side={row.side}>
                <div><strong>{row.side === 'BUY' ? buy : sell} · {money.format(row.price * row.quantity)}</strong>
                <small>{money.format(row.price)} × {row.quantity.toLocaleString(i18n.language, {maximumFractionDigits: 8})}</small></div>
                <div>{tr('direct')}
                <small>{row.date}</small></div>
                {deleting === row.id && <button onClick={() => setDeleting('')}>{t('common:cancel')}</button>}
                <button onClick={() => {
                    if (deleting !== row.id) return setDeleting(row.id);
                    journal.save(items => items.filter(item => item.id !== row.id));
                    setDeleting('');
                }}>{deleting === row.id ? tr('confirm') : t('common:delete')}</button>
            </article>;
        })}
    </section>;
}
