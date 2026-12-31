import {DirectResults} from './JournalFees';
import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import DirectTradeEditor from './DirectTradeEditor';
import {saleSummary, type DirectEntry, type useTradeJournal} from './useTradeJournal';
import './TradeJournal.css';

export type Journal = ReturnType<typeof useTradeJournal>;

export function JournalStatus({journal}: {journal: Journal}) {
    const {t} = useTranslation('main');
    return <>
        {journal.loading && <small role="status">{t('stockAnalysis.loading')}</small>}
        {journal.fees.failed && <button className="modal-action-cancel" onClick={journal.fees.retry}>
            {t('stockAnalysis.journal.charges')} · {t('stockAnalysis.retry')}</button>}
        {journal.failed && <button className="modal-action-cancel" onClick={journal.retrySave}>
            {t('stockAnalysis.journal.title')} · {t('stockAnalysis.connection.failed')} · {t('stockAnalysis.retry')}</button>}
    </>;
}

export default function TradeJournal({journal, stockKey, currency, onCancel, embedded = false}: {onCancel?: () => void; embedded?: boolean; journal: Journal; stockKey: string; currency: string}) {
    const {t, i18n} = useTranslation('main');

    const [addSale, setAddSale] = useState(false);
    const [deleting, setDeleting] = useState('');
    const rows = journal.entries.get(stockKey) ?? [];
    const tr = (key: string) => t('stockAnalysis.journal.' + key);
    const buy = t('stockAnalysis.trade.buySide');
    const sell = t('stockAnalysis.trade.sell');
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
        {journal.loaded && editor === 'new' && <DirectTradeEditor rates={journal.fees.rates} stockKey={stockKey} money={money} onSave={save} onCancel={close}/>}
        {journal.loaded && !editor && <button className="journal-add" onClick={() => setEditor('new')}>+ {tr('add')}</button>}
        {!embedded && <JournalStatus journal={journal}/>}
        {!editor && !rows.length && !journal.loading && <p>{tr('empty')}</p>}
        {rows.map(row => {
            if (editor && editor !== 'new' && editor.id === row.id) return <DirectTradeEditor rates={journal.fees.rates} key={row.id}
                entry={row} addSale={addSale} stockKey={stockKey} money={money} onSave={save} onCancel={close}/>;
            const sales = row.sales ?? [];
            const {remaining} = saleSummary(row, sales);
            return <article className="journal-direct" key={row.id}>
                <div className="journal-direct-head">
                    <strong>{tr('direct')}</strong>
                    {row.side === 'BUY' && <>
                        {journal.fees.rates && <DirectResults buy={row} sales={sales} rates={journal.fees.rates} money={money}/>}
                        {remaining > 0 && <button disabled={!!editor} onClick={() => {setAddSale(true); setEditor(row);}}>
                            + {tr('addSale')}
                        </button>}
                        <button disabled={!!editor} onClick={() => {setAddSale(false); setEditor(row);}}>{t('common:edit')}</button>
                    </>}
                {deleting === row.id && <button onClick={() => setDeleting('')}>{t('common:cancel')}</button>}
                <button onClick={() => {
                    if (deleting !== row.id) return setDeleting(row.id);
                    journal.save(items => items.filter(item => item.id !== row.id));
                    setDeleting('');
                }}>{deleting === row.id ? tr('confirm') : t('common:delete')}</button>
                </div>
                {[row, ...sales].map((leg, index) => {
                    const isBuy = !index && row.side === 'BUY';
                    return <div className="journal-leg" key={index} data-sale={!isBuy}>
                        <strong>{isBuy ? buy : sell}</strong><time>{leg.date}</time>
                        <span>{money.format(leg.price)} × {leg.quantity.toLocaleString(i18n.language, {maximumFractionDigits: 8})}</span>
                        <b>{money.format(leg.price * leg.quantity)}</b>
                    </div>;
                })}
            </article>;
        })}
    </section>;
}
