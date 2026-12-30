import StockInstrumentTitle from './StockInstrumentTitle';
import {stockSymbolCode} from '../../utils/stockSymbols';
import {formatStockDate} from './formatStockDate';
import {useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {CalendarDays, Pencil, Trash2} from 'lucide-react';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';
import type {InstrumentMemoDraft, StockMarket, StockMemoDraft} from '../../services/stockAnalysis';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import './StockMemoDialog.css';

import {MemoContentViewer} from '../MemoModal/MemoContentViewer';
import MemoEditor from '../MemoModal/LazyMemoEditor';

type Props = {
    name: string;
    editing: boolean;
    onEdit: () => void;
    onClose: () => void;
    onDelete: () => Promise<void>;
} & ({
    instrument: {market: StockMarket; symbol: string};
    day?: never;
    memo?: InstrumentMemoDraft;
    onSave: (draft: InstrumentMemoDraft) => Promise<void>;
} | {
    instrument?: never;
    day: string;
    memo?: StockMemoDraft;
    onSave: (draft: StockMemoDraft) => Promise<void>;
});

export default function StockMemoDialog(props: Props) {
    const {instrument, day, name, memo, editing, onEdit, onClose, onDelete} = props;
    const memoTitle = instrument ? undefined : memo?.title;
    const editor = useRef<{html: () => string; dirty: () => boolean; busy: () => boolean} | null>(null);
    const uploaded = useRef(false);
    const cancel = () => {
        if (editor.current?.busy()) return;
        if (instrument && uploaded.current) {
            void import('../../services/api').then(({api}) => api.cleanupMemoAttachments(instrument, memo?.content ?? '')).catch(console.error);
        }
        onClose();
    };
    const {t, i18n} = useTranslation(['main', 'common']);
    const [title, setTitle] = useState(memoTitle ?? '');
    const [content, setContent] = useState(memo?.content ?? '');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState(false);
    const remove = async () => {
        if (deleting) return;
        setDeleting(true);
        setDeleteError(false);
        try {
            await onDelete();
        } catch {
            setDeleteError(true);
            setConfirmDelete(false);
            setDeleting(false);
        }
    };
    const date = day && formatStockDate(day, i18n.resolvedLanguage);
    const save = async (html = '') => {
        if (saving || (instrument ? !html : !title.trim())) return;
        setSaving(true);
        setError(false);
        try {
            if (instrument) await props.onSave({content: html});
            else await props.onSave({title: title.trim(), content: content.trim()});
        } catch {
            setError(true);
            setSaving(false);
        }
    };
    const Container = instrument ? 'div' : 'form';
    return <ModalOverlay onClose={saving || deleting ? undefined : cancel} closeOnBackdrop captureEscape aria-labelledby="stock-memo-heading">
        <Container className={instrument ? 'stock-memo-dialog instrument-memo-dialog' : 'stock-memo-dialog'} onSubmit={event => {event.preventDefault(); void save();}}>
            <header className="stock-memo-heading">
                {instrument ? <StockInstrumentTitle id="stock-memo-heading" symbol={stockSymbolCode(instrument.symbol)} name={name}/>
                    : <div className="stock-memo-context">
                        <span id={editing ? 'stock-memo-heading' : undefined}>{name}</span>
                        <time dateTime={day}><CalendarDays size={13} aria-hidden="true"/>{date}</time>
                    </div>}
                <ModalCloseButton disabled={saving || deleting} onClick={cancel}/>
            </header>
            {!editing && !instrument && <h2 id="stock-memo-heading">{memoTitle}</h2>}
            {editing && instrument ? <>
                <MemoEditor stateRef={editor} initialHtml={content} maxHtmlLength={100000} requireContent
                    onEnsureMemoId={async () => {
                        uploaded.current = true;
                        return instrument;
                    }}
                    onSave={save} onCancel={cancel}/>
                {error && <p role="alert">{t('stockAnalysis.memoSaveError')}</p>}
            </> : editing ? <>
                <input aria-label={t('stockAnalysis.memoTitle')} placeholder={t('stockAnalysis.memoTitle')}
                       value={title} maxLength={120} required disabled={saving} onChange={event => setTitle(event.target.value)}/>
                <textarea aria-label={t('stockAnalysis.memoContent')} placeholder={t('stockAnalysis.memoContent')}
                          value={content} maxLength={10000} disabled={saving} onChange={event => setContent(event.target.value)}/>
                {error && <p role="alert">{t('stockAnalysis.memoSaveError')}</p>}
                <footer>
                    <button type="button" className="modal-action-cancel" disabled={saving} onClick={cancel}>{t('common:cancel')}</button>
                    <button type="submit" className="modal-action-submit" disabled={saving || !title.trim()}>{t('common:save')}</button>
                </footer>
            </> : <>
                {instrument ? <MemoContentViewer initialHtml={content} attachments/>
                    : <p className="stock-memo-content">{memo?.content}</p>}
                {deleteError && <p role="alert">{t('stockAnalysis.memoDeleteError')}</p>}
                <footer>
                    <button type="button" className="modal-action-cancel stock-memo-delete" disabled={deleting} onClick={() => setConfirmDelete(true)}><Trash2 size={14} aria-hidden="true"/>{t('common:delete')}</button>
                    <button type="button" className="modal-action-submit" disabled={deleting} onClick={onEdit}><Pencil size={14} aria-hidden="true"/>{t('common:edit')}</button>
                </footer>
            </>}
        </Container>
        {confirmDelete && <ConfirmModal className="stock-memo-delete-confirm" title={t('stockAnalysis.memoDeleteConfirm')} description={memoTitle ?? name}
            actionLayout="horizontal" loading={deleting} loadingValue="delete"
            options={[{value: 'cancel', label: t('common:cancel')}, {value: 'delete', label: t('common:delete'), variant: 'danger'}]}
            onClose={() => setConfirmDelete(false)} onSelect={value => {if (value === 'delete') void remove(); else setConfirmDelete(false);}}/>}
    </ModalOverlay>;
}
