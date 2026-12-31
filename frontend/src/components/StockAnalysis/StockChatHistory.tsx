import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {History, LoaderCircle, CircleAlert, ListX, Trash2} from 'lucide-react';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import {assertOk} from '../../utils/apiError';
import type {Message} from '../../types';
import './StockChatHistory.css';

interface Conversation {id: string; title: string; updated_at: string; messages?: Message[]}
export default function StockChatHistory({symbol, name, onClose, onSelect, onDeleted}: {
    symbol: string; name: string; onDeleted: () => void; onClose: () => void; onSelect: (id: string, messages: Message[]) => void;
}) {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string) => t(`stockAnalysis.discussion.${key}`);
    const [rows, setRows] = useState<Conversation[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [selecting, setSelecting] = useState(false);
    const [scope, setScope] = useState<'current' | 'all' | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState(false);
    const baseUrl = '/api/stock-analysis/conversations';
    const currentUrl = `${baseUrl}/${encodeURIComponent(symbol)}`;
    const clearHistory = async () => {
        if (!scope || deleting) return;
        setDeleting(true);
        setDeleteError(false);
        try {
            await assertOk(await fetch(scope === 'all' ? baseUrl : currentUrl, {method: 'DELETE'}));
            setRows([]);
            setError(false);
            onDeleted();
        } catch {
            setDeleteError(true);
        } finally {
            setDeleting(false);
            setScope(null);
        }
    };
    useEffect(() => {
        const controller = new AbortController();
        fetch(currentUrl, {signal: controller.signal})
            .then(async response => {await assertOk(response); return response.json();})
            .then(result => {if (!controller.signal.aborted) {setRows(result); setLoading(false);}})
            .catch(() => {if (!controller.signal.aborted) {setError(true); setLoading(false);}});
        return () => controller.abort();
    }, [currentUrl]);
    const select = async (id: string) => {
        setSelecting(true);
        setError(false);
        try {
            const response = await fetch(`${currentUrl}/${id}`);
            await assertOk(response);
            const data: Conversation = await response.json();
            onSelect(id, data.messages ?? []);
        } catch {setError(true); setSelecting(false);}
    };
    return <>
    <ModalOverlay className="stock-chat-history-overlay" onClose={selecting || scope ? undefined : onClose} closeOnBackdrop captureEscape aria-labelledby="stock-chat-history-title">
        <section className="stock-chat-history">
            <header><h2 id="stock-chat-history-title">{tr('historyTitle')}</h2><ModalCloseButton onClick={onClose} disabled={selecting}/></header>
            {loading && <div className="stock-chat-history-state" role="status"><LoaderCircle size={22} className="stock-chat-history-spinner" aria-hidden="true"/><p>{t('stockAnalysis.loading')}</p></div>}
            {error && <div className="stock-chat-history-state" role="alert"><CircleAlert size={28} aria-hidden="true"/><p>{tr('historyError')}</p></div>}
            {!loading && !error && !rows.length && <div className="stock-chat-history-state"><History size={32} strokeWidth={1.5} aria-hidden="true"/><p>{tr('historyEmpty')}</p></div>}
            {!loading && !error && rows.length > 0 && <ul>{rows.map(row => <li key={row.id}><button type="button" disabled={selecting} onClick={() => void select(row.id)}>
                <span>{row.title}</span><time dateTime={row.updated_at}>{new Intl.DateTimeFormat(i18n.resolvedLanguage ?? i18n.language, {month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'}).format(new Date(row.updated_at))}</time>
            </button></li>)}</ul>}
            {deleteError && <p role="alert">{tr('historyDeleteError')}</p>}
            <footer className="stock-history-actions">
                <button className="confirm-modal-btn" type="button" disabled={loading || selecting || !rows.length} onClick={() => setScope('current')}>
                    <ListX size={16} aria-hidden="true"/>
                    <span className="confirm-modal-btn-label">{tr('deleteCurrent')}</span>
                </button>
                <button className="confirm-modal-btn danger" type="button" disabled={loading || selecting} onClick={() => setScope('all')}>
                    <Trash2 size={16} aria-hidden="true"/>
                    <span className="confirm-modal-btn-label">{tr('deleteAll')}</span>
                </button>
            </footer>
        </section>
    </ModalOverlay>
    {scope && <ConfirmModal title={tr(scope === 'all' ? 'deleteAll' : 'deleteCurrent')}
        description={scope === 'all' ? tr('confirmDeleteAll') : t('stockAnalysis.discussion.confirmDeleteCurrent', {
            target: symbol.startsWith('MARKET-') ? tr('sharedHistory') + ' (' + symbol.slice(7) + ')' : name + ' (' + symbol + ')',
        })}
        actionLayout="horizontal" loading={deleting} loadingValue="delete"
        options={[{value: 'cancel', label: t('common:cancel')}, {value: 'delete', label: t('common:delete'), variant: 'danger'}]}
        onClose={() => setScope(null)} onSelect={value => value === 'delete' ? void clearHistory() : setScope(null)}/>}
    </>;
}
