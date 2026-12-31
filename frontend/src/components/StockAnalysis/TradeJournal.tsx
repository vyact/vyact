import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import {JournalPosition} from './TradePositionDetails';
import type {WatchlistActions} from './StockWatchlistButton';
import DirectTradeEditor from './DirectTradeEditor';
import {saleSummary, type DirectEntry, type useTradeJournal} from './useTradeJournal';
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

export default function TradeJournal({journal, stockKey, currency, watchlist, onCancel, embedded = false}: {onCancel?: () => void; watchlist: WatchlistActions; embedded?: boolean; journal: Journal; stockKey: string; currency: string}) {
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
        {editor === 'new' && <DirectTradeEditor stockKey={stockKey} money={money} onSave={save} onCancel={close}/>}
        {!editor && <button className="journal-add" onClick={() => setEditor('new')}>+ {tr('add')}</button>}
        {!embedded && <JournalStatus journal={journal}/>}
        {!editor && !rows.length && !journal.loading && <p>{tr('empty')}</p>}
        {rows.map(row => {
            if (row.source !== 'direct') return <JournalPosition key={row.id} entry={row} watchlist={watchlist}/>;
            if (editor && editor !== 'new' && editor.id === row.id) return <DirectTradeEditor key={row.id}
                entry={row} addSale={addSale} stockKey={stockKey} money={money} onSave={save} onCancel={close}/>;
            const sales = row.sales ?? [];
            const {remaining, realized} = saleSummary(row, sales);
            return <article className="journal-direct" key={row.id}>
                <div className="journal-direct-head">
                    <strong>{tr('direct')}</strong>
                    {row.side === 'BUY' && <>
                        <span>{tr('remaining')} {remaining.toLocaleString(i18n.language, {maximumFractionDigits: 8})}</span>
                        {!!sales.length && <b data-direction={realized >= 0 ? 'up' : 'down'}>{tr('realized')} {money.format(realized)}</b>}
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
