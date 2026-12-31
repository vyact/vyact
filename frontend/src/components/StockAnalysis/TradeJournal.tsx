import type {JournalClose} from './journalClose';
import {DirectResults} from './JournalFees';
import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import DirectTradeEditor from './DirectTradeEditor';
import {Pencil, Trash2} from 'lucide-react';
import StockLoadingIndicator from './StockLoadingIndicator';
import {orderedTrades, saleSummary, settlementMoney, tradeCharges, type JournalFees, type DirectEntry, type useTradeJournal} from './useTradeJournal';
import './TradeJournal.css';

export type Journal = ReturnType<typeof useTradeJournal>;

export function JournalStatus({journal}: {journal: Journal}) {
    const {t} = useTranslation('main');
    return <>
        {(journal.loading || journal.saving || journal.fees.saving) && <StockLoadingIndicator overlay iconOnly title={t('stockAnalysis.journal.title')}/>}
        {journal.fees.failed && <button className="modal-action-cancel" onClick={journal.fees.retry}>
            {t('stockAnalysis.journal.charges')} · {t('stockAnalysis.retry')}</button>}
        {journal.failed && <button className="modal-action-cancel" onClick={journal.retrySave}>
            {t('stockAnalysis.journal.title')} · {t('stockAnalysis.connection.failed')} · {t('stockAnalysis.retry')}</button>}
    </>;
}

export default function TradeJournal({journal, stockKey, currency, onCancel, closingPrice, embedded = false}: {closingPrice?: JournalClose | null; onCancel?: () => void; embedded?: boolean; journal: Journal; stockKey: string; currency: string}) {
    const {t, i18n} = useTranslation('main');

    const [append, setAppend] = useState<'buy' | 'sale' | null>(null);
    const [deleting, setDeleting] = useState('');
    const rows = journal.entries.get(stockKey) ?? [];
    const tr = (key: string) => t('stockAnalysis.journal.' + key);
    const money = new Intl.NumberFormat(i18n.language, {style: 'currency', currency, maximumFractionDigits: 8});
    const [editor, setEditor] = useState<DirectEntry | 'new' | null>(() => !rows.length ? 'new' : null);
    const close = () => {
        if (!rows.length && embedded) onCancel?.();
        setEditor(null);
    };
    const save = (record: DirectEntry) => {
        void journal.save(items => editor === 'new' ? [record, ...items]
            : items.map(row => row.id === record.id ? record : row));
        setEditor(null);
    };
    return <section className="stock-analysis-detail-panel trade-journal stock-market-colors" data-market={stockKey.split(':')[0]}>
        {journal.loaded && editor === 'new' && <DirectTradeEditor closingPrice={closingPrice} rates={journal.fees.rates} stockKey={stockKey} money={money} onSave={save} onCancel={close}/>}
        {journal.loaded && !editor && <button className="journal-add" onClick={() => setEditor('new')}>+ {tr('add')}</button>}
        {!embedded && <JournalStatus journal={journal}/>}
        {!editor && !rows.length && !journal.loading && !journal.saving && <p>{tr('empty')}</p>}
        {rows.map(row => {
            if (editor && editor !== 'new' && editor.id === row.id) return <DirectTradeEditor closingPrice={closingPrice} rates={journal.fees.rates} key={row.id}
                entry={row} addSale={append === 'sale'} addBuy={append === 'buy'} stockKey={stockKey} money={money} onSave={save} onCancel={close}/>;
            const sales = row.sales ?? [];
            const {remaining} = saleSummary(row, sales);
            return <article className="journal-direct" key={row.id}>
                <div className="journal-direct-head">
                    {row.side === 'BUY' && journal.fees.rates &&
                        <DirectResults buy={row} sales={sales} rates={journal.fees.rates} money={money}/>}
                    <div className="journal-actions">
                        {row.side === 'BUY' && <>
                            <button className="journal-buy-add" disabled={!!editor} onClick={() => {setAppend('buy'); setEditor(row);}}>+ {tr('addBuy')}</button>
                            {remaining > 0 && <button className="journal-sale-add" disabled={!!editor} onClick={() => {setAppend('sale'); setEditor(row);}}>
                                + {tr('addSale')}
                            </button>}
                            <button className="journal-edit" disabled={!!editor} onClick={() => {setAppend(null); setEditor(row);}}><Pencil size={14}/>{t('common:edit')}</button>
                        </>}
                        {deleting === row.id && <button onClick={() => setDeleting('')}>{t('common:cancel')}</button>}
                        <button className="journal-delete" disabled={!!editor} onClick={() => {
                            if (deleting !== row.id) return setDeleting(row.id);
                            journal.save(items => items.filter(item => item.id !== row.id));
                            setDeleting('');
                        }}><Trash2 size={14}/>{deleting === row.id ? tr('confirm') : t('common:delete')}</button>
                    </div>
                </div>
                <TradeLegs row={row} money={money} rates={journal.fees.rates}/>
            </article>;
        })}
    </section>;
}

function TradeLegs({row, money, rates}: {row: DirectEntry; money: Intl.NumberFormat; rates?: JournalFees}) {
    const {t, i18n} = useTranslation('main');
    const settled = settlementMoney(money);
    const currency = money.resolvedOptions().currency!;
    const columns = ['side', 'date', 'price', 'quantity', 'amount', 'commission', 'taxFee'];
    return <div className="journal-legs">
        <table>
            <thead><tr>{columns.map(key => <th key={key} scope="col">{t('stockAnalysis.journal.' + key)}</th>)}</tr></thead>
            <tbody>{orderedTrades(row, row.sales ?? []).map(({leg, sale}, index) => {
                const side = sale ? 'SELL' : row.side;
                const amount = leg.price * leg.quantity;
                const costs = rates && tradeCharges(amount, side, rates, currency);
                return <tr key={index} data-sale={side === 'SELL'}>
                    <td><strong className="journal-side">{t(side === 'BUY' ? 'stockAnalysis.trade.buySide' : 'stockAnalysis.trade.sell')}</strong></td>
                    <td><time>{leg.date}</time></td>
                    <td>{leg.price.toLocaleString(i18n.language, {maximumFractionDigits: 8})}</td>
                    <td>{leg.quantity.toLocaleString(i18n.language, {maximumFractionDigits: 8})}</td>
                    <td><b>{settled.format(amount)}</b></td>
                    <td>{costs ? settled.format(costs.commission) : '–'}</td>
                    <td>{costs && side === 'SELL' ? settled.format(costs.tax) : '–'}</td>
                </tr>;
            })}</tbody>
        </table>
    </div>;
}
